const express = require('express');
const pool = require('../db');
const validar = require('../middleware/validar');
const { requiereAutenticacion, requiereAdmin } = require('../middleware/auth');
const {
    publicacionSchema, solicitudSchema, respuestaSchema,
    reporteSchema, calificacionSchema, idParamSchema, mensajeSchema, avisoSchema
} = require('../schemas/validaciones');
const { subirImagenPublicacion } = require('../middleware/subidas');
const { limiteSubidas } = require('../middleware/limitadores');
const { subirImagen, borrarImagen } = require('../utils/supabase');

const { leerPagina, respuestaPagina } = require('../utils/paginar');

const router = express.Router();
router.use(requiereAutenticacion);  

router.get('/publicaciones', async (req, res, next) => {
    try {
        const { pagina, limite, offset } = leerPagina(req.query, 24, 9);
        const q = `%${(req.query.q || '').trim().slice(0, 60).replace(/[\\%_]/g, '\\$&')}%`;
        const tipo = ['venta', 'intercambio', 'donacion'].includes(req.query.tipo) ? req.query.tipo : null;
        const filtro = `p.estado = 'disponible'
            AND ($1::text IS NULL OR p.tipo::text = $1::text)
            AND (p.titulo ILIKE $2 OR COALESCE(p.categoria,'') ILIKE $2 OR COALESCE(p.descripcion,'') ILIKE $2)`;
        const total = await pool.query(`SELECT COUNT(*) FROM circular.publicaciones p WHERE ${filtro}`, [tipo, q]);
        const r = await pool.query(
            `SELECT p.id, p.usuario_id, p.titulo, p.descripcion, p.categoria, p.tipo,
                    p.precio, p.condicion, p.imagen_url, p.fecha_publicacion, u.usuario AS vendedor
             FROM circular.publicaciones p
             JOIN public.usuarios u ON u.id = p.usuario_id
             WHERE ${filtro}
             ORDER BY p.fecha_publicacion DESC LIMIT $3 OFFSET $4`,
            [tipo, q, limite, offset]
        );
        res.json(respuestaPagina(r.rows, Number(total.rows[0].count), pagina, limite));
    } catch (e) { next(e); }
});

router.get('/publicaciones/mias', async (req, res, next) => {
    try {
        const r = await pool.query(
            `SELECT id, titulo, descripcion, categoria, tipo, precio, condicion, estado, fecha_publicacion, aviso_admin
             FROM circular.publicaciones
             WHERE usuario_id = $1
             ORDER BY fecha_publicacion DESC`,
            [req.cuenta.id]
        );
        res.json(r.rows);
    } catch (e) { next(e); }
});

router.post('/publicaciones', limiteSubidas, subirImagenPublicacion, validar(publicacionSchema),
    async (req, res, next) => {
        let imagenUrl = null;
        try {
            const { titulo, descripcion, categoria, tipo, precio, condicion } = req.body;

            if (req.file) {
                imagenUrl = await subirImagen(
                    req.file.buffer, req.file.mimetype, `publicaciones/${req.cuenta.id}`
                );
            }

            const r = await pool.query(
                `INSERT INTO circular.publicaciones
                     (usuario_id, titulo, descripcion, categoria, tipo, precio, condicion, imagen_url)
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING *`,
                [
                    req.cuenta.id, titulo, descripcion || null, categoria || null, tipo,
                    tipo === 'venta' ? precio : null,
                    condicion || null,
                    imagenUrl
                ]
            );
            res.status(201).json(r.rows[0]);
        } catch (e) {
            // si falló la BD, no dejamos la foto huérfana en el bucket
            if (imagenUrl) await borrarImagen(imagenUrl);
            next(e);
        }
    }
);

router.patch('/publicaciones/:id', limiteSubidas, subirImagenPublicacion,
    validar(idParamSchema, 'params'), validar(publicacionSchema),
    async (req, res, next) => {
        let imagenNueva = null;
        try {
            const { titulo, descripcion, categoria, tipo, precio, condicion } = req.body;
            const actual = await pool.query(
                `SELECT imagen_url FROM circular.publicaciones
                 WHERE id = $1 AND usuario_id = $2 AND estado = 'disponible'`,
                [req.params.id, req.cuenta.id]
            );
            if (actual.rows.length === 0) {
                return res.status(404).json({ message: 'Publicación no encontrada o ya no se puede editar.' });
            }
            if (req.file) {
                imagenNueva = await subirImagen(req.file.buffer, req.file.mimetype, `publicaciones/${req.cuenta.id}`);
            }
            const r = await pool.query(
                `UPDATE circular.publicaciones
                 SET titulo=$1, descripcion=$2, categoria=$3, tipo=$4, precio=$5, condicion=$6,
                     imagen_url = COALESCE($7, imagen_url), aviso_admin = NULL
                 WHERE id = $8 RETURNING *`,
                [titulo, descripcion || null, categoria || null, tipo,
                 tipo === 'venta' ? precio : null, condicion || null, imagenNueva, req.params.id]
            );
            if (imagenNueva) await borrarImagen(actual.rows[0].imagen_url);
            res.json(r.rows[0]);
        } catch (e) {
            if (imagenNueva) await borrarImagen(imagenNueva);
            next(e);
        }
    }
);

router.patch('/solicitudes/:id/confirmar', validar(idParamSchema, 'params'), async (req, res, next) => {
    const client = await pool.connect();
    try {
        await client.query('BEGIN');
        const s = await client.query(
            `SELECT s.publicacion_id, p.usuario_id AS vendedor_id
             FROM circular.solicitudes s JOIN circular.publicaciones p ON p.id = s.publicacion_id
             WHERE s.id = $1 AND s.estado = 'aceptada' AND p.estado = 'reservado'
               AND (s.solicitante_id = $2 OR p.usuario_id = $2)
             FOR UPDATE OF s`,
            [req.params.id, req.cuenta.id]
        );
        if (s.rowCount === 0) {
            await client.query('ROLLBACK');
            return res.status(404).json({ message: 'Solicitud no encontrada.' });
        }
        const columna = s.rows[0].vendedor_id === req.cuenta.id ? 'entregado_vendedor' : 'recibido_solicitante';
        const r = await client.query(
            `UPDATE circular.solicitudes SET ${columna} = true WHERE id = $1
             RETURNING entregado_vendedor, recibido_solicitante`, [req.params.id]);
        const completo = r.rows[0].entregado_vendedor && r.rows[0].recibido_solicitante;
        if (completo) {
            await client.query(`UPDATE circular.publicaciones SET estado = 'entregado' WHERE id = $1`,
                [s.rows[0].publicacion_id]);
            await client.query('DELETE FROM circular.mensajes WHERE solicitud_id = $1', [req.params.id]);
        }
        await client.query('COMMIT');
        res.json({
            completo,
            message: completo ? 'Entrega confirmada por ambos. El chat fue borrado.'
                              : 'Confirmación registrada. Falta la otra parte.'
        });
    } catch (e) {
        await client.query('ROLLBACK').catch(() => {});
        next(e);
    } finally { client.release(); }
});

router.delete('/publicaciones/:id', validar(idParamSchema, 'params'),
    async (req, res, next) => {
        const client = await pool.connect();
        try {
            await client.query('BEGIN');

            const pub = await client.query(
                `SELECT id, imagen_url FROM circular.publicaciones
                 WHERE id = $1 AND (usuario_id = $2 OR $3::text = 'admin')`,
                [req.params.id, req.cuenta.id, req.cuenta.rol]
            );
            if (pub.rowCount === 0) {
                await client.query('ROLLBACK');
                return res.status(404).json({ message: 'Publicación no encontrada.' });
            }

            await client.query(
                `DELETE FROM circular.calificaciones
                 WHERE solicitud_id IN (SELECT id FROM circular.solicitudes WHERE publicacion_id = $1)`,
                [req.params.id]
            );
            await client.query('DELETE FROM circular.solicitudes WHERE publicacion_id = $1', [req.params.id]);
            await client.query('DELETE FROM circular.reportes WHERE publicacion_id = $1', [req.params.id]);
            await client.query('DELETE FROM circular.publicaciones WHERE id = $1', [req.params.id]);

            await client.query('COMMIT');
            await borrarImagen(pub.rows[0].imagen_url);
            res.json({ message: 'Publicación eliminada.' });
        } catch (e) {
            await client.query('ROLLBACK').catch(() => {});
            next(e);
        } finally {
            client.release();
        }
    }
);

router.post('/publicaciones/:id/solicitudes',
    validar(idParamSchema, 'params'), validar(solicitudSchema),
    async (req, res, next) => {
        try {
            const pub = await pool.query(
                `SELECT usuario_id FROM circular.publicaciones
                 WHERE id = $1 AND estado = 'disponible'`,
                [req.params.id]
            );
            if (pub.rows.length === 0) {
                return res.status(404).json({ message: 'Publicación no disponible.' });
            }
            if (pub.rows[0].usuario_id === req.cuenta.id) {
                return res.status(400).json({ message: 'No puedes pedir tu propia publicación.' });
            }

            const r = await pool.query(
                `INSERT INTO circular.solicitudes (publicacion_id, solicitante_id, mensaje)
                 VALUES ($1, $2, $3) RETURNING *`,
                [req.params.id, req.cuenta.id, req.body.mensaje || null]
            );
            res.status(201).json(r.rows[0]);
        } catch (e) { next(e); }
    }
);

router.get('/solicitudes/recibidas', async (req, res, next) => {
    try {
        const r = await pool.query(
            `SELECT s.id, p.titulo, u.usuario AS solicitante, s.mensaje, s.estado, s.fecha, s.entregado_vendedor, s.recibido_solicitante, p.estado AS estado_pub
             FROM circular.solicitudes s
             JOIN circular.publicaciones p ON p.id = s.publicacion_id
             JOIN public.usuarios u ON u.id = s.solicitante_id
             WHERE p.usuario_id = $1
             ORDER BY s.fecha DESC`,
            [req.cuenta.id]
        );
        res.json(r.rows);
    } catch (e) { next(e); }
});

router.get('/solicitudes/enviadas', async (req, res, next) => {
    try {
        const r = await pool.query(
            `SELECT s.id, p.titulo, v.usuario AS vendedor, s.estado, s.fecha, s.entregado_vendedor, s.recibido_solicitante, p.estado AS estado_pub,
                    EXISTS (SELECT 1 FROM circular.calificaciones c
                            WHERE c.solicitud_id = s.id AND c.calificador_id = $1) AS calificada
             FROM circular.solicitudes s
             JOIN circular.publicaciones p ON p.id = s.publicacion_id
             JOIN public.usuarios v ON v.id = p.usuario_id
             WHERE s.solicitante_id = $1
             ORDER BY s.fecha DESC`,
            [req.cuenta.id]
        );
        res.json(r.rows);
    } catch (e) { next(e); }
});

router.patch('/solicitudes/:id', validar(idParamSchema, 'params'), validar(respuestaSchema),
    async (req, res, next) => {
        try {
            const r = await pool.query(
                `UPDATE circular.solicitudes s SET estado = $1
                 FROM circular.publicaciones p
                 WHERE s.id = $2 AND p.id = s.publicacion_id
                   AND p.usuario_id = $3 AND s.estado = 'pendiente'
                 RETURNING s.id, s.publicacion_id, s.estado`,
                [req.body.estado, req.params.id, req.cuenta.id]
            );
            if (r.rowCount === 0) {
                return res.status(404).json({ message: 'Solicitud pendiente no encontrada.' });
            }

            if (req.body.estado === 'aceptada') {
                const { publicacion_id } = r.rows[0];
                await pool.query(
                    `UPDATE circular.publicaciones SET estado = 'reservado' WHERE id = $1`,
                    [publicacion_id]
                );
                await pool.query(
                    `UPDATE circular.solicitudes SET estado = 'rechazada'
                     WHERE publicacion_id = $1 AND id <> $2 AND estado = 'pendiente'`,
                    [publicacion_id, req.params.id]
                );
            }
            res.json(r.rows[0]);
        } catch (e) { next(e); }
    }
);

router.post('/solicitudes/:id/calificar',
    validar(idParamSchema, 'params'), validar(calificacionSchema),
    async (req, res, next) => {
        try {
            const sol = await pool.query(
                `SELECT id FROM circular.solicitudes
                 WHERE id = $1 AND solicitante_id = $2 AND estado = 'aceptada'`,
                [req.params.id, req.cuenta.id]
            );
            if (sol.rows.length === 0) {
                return res.status(404).json({ message: 'Solicitud aceptada no encontrada.' });
            }

            const ya = await pool.query(
                `SELECT 1 FROM circular.calificaciones
                 WHERE solicitud_id = $1 AND calificador_id = $2`,
                [req.params.id, req.cuenta.id]
            );
            if (ya.rows.length > 0) {
                return res.status(409).json({ message: 'Ya calificaste esta solicitud.' });
            }

            const r = await pool.query(
                `INSERT INTO circular.calificaciones (solicitud_id, calificador_id, puntaje, comentario)
                 VALUES ($1, $2, $3, $4) RETURNING *`,
                [req.params.id, req.cuenta.id, req.body.puntaje, req.body.comentario || null]
            );
            res.status(201).json(r.rows[0]);
        } catch (e) { next(e); }
    }
);

async function chatPermitido(solicitudId, usuarioId) {
    const r = await pool.query(
        `SELECT 1 FROM circular.solicitudes s
         JOIN circular.publicaciones p ON p.id = s.publicacion_id
         WHERE s.id = $1 AND s.estado IN ('pendiente','aceptada') AND p.estado <> 'entregado'
           AND (s.solicitante_id = $2 OR p.usuario_id = $2)`,
        [solicitudId, usuarioId]
    );
    return r.rowCount > 0;
}

router.get('/solicitudes/:id/mensajes', validar(idParamSchema, 'params'), async (req, res, next) => {
    try {
        if (!(await chatPermitido(req.params.id, req.cuenta.id))) {
            return res.status(404).json({ message: 'Chat no disponible.' });
        }
        const r = await pool.query(
            `SELECT m.id, m.texto, m.fecha, m.emisor_id, u.usuario AS emisor
             FROM circular.mensajes m JOIN public.usuarios u ON u.id = m.emisor_id
             WHERE m.solicitud_id = $1 ORDER BY m.id LIMIT 200`,
            [req.params.id]
        );
        res.json(r.rows);
    } catch (e) { next(e); }
});

router.post('/solicitudes/:id/mensajes', validar(idParamSchema, 'params'), validar(mensajeSchema),
    async (req, res, next) => {
        try {
            if (!(await chatPermitido(req.params.id, req.cuenta.id))) {
                return res.status(404).json({ message: 'Chat no disponible.' });
            }
            await pool.query(
                `INSERT INTO circular.mensajes (solicitud_id, emisor_id, texto) VALUES ($1, $2, $3)`,
                [req.params.id, req.cuenta.id, req.body.texto]
            );
            res.status(201).json({ message: 'Enviado.' });
        } catch (e) { next(e); }
    }
);

router.post('/publicaciones/:id/reportes',
    validar(idParamSchema, 'params'), validar(reporteSchema),
    async (req, res, next) => {
        try {
            const pub = await pool.query(
                'SELECT usuario_id FROM circular.publicaciones WHERE id = $1',
                [req.params.id]
            );
            if (pub.rows.length === 0) {
                return res.status(404).json({ message: 'Publicación no encontrada.' });
            }
            if (pub.rows[0].usuario_id === req.cuenta.id) {
                return res.status(400).json({ message: 'No puedes reportar tu propia publicación.' });
            }

            await pool.query(
                `INSERT INTO circular.reportes (publicacion_id, reportado_por, motivo)
                 VALUES ($1, $2, $3)`,
                [req.params.id, req.cuenta.id, req.body.motivo]
            );
            res.status(201).json({ message: 'Reporte enviado. Gracias por avisar.' });
        } catch (e) { next(e); }
    }
);

router.get('/reportes', requiereAdmin, async (req, res, next) => {
    try {
        const r = await pool.query(
            `SELECT r.id, r.publicacion_id, p.titulo, p.descripcion, p.categoria, p.tipo, p.precio,
                    p.condicion, p.imagen_url, p.aviso_admin, v.usuario AS vendedor,
                    u.usuario AS reportado_por, r.motivo
             FROM circular.reportes r
             JOIN circular.publicaciones p ON p.id = r.publicacion_id
             JOIN public.usuarios v ON v.id = p.usuario_id
             JOIN public.usuarios u ON u.id = r.reportado_por
             WHERE r.estado = 'abierto'
             ORDER BY r.id DESC`
        );
        res.json(r.rows);
    } catch (e) { next(e); }
});

router.patch('/reportes/:id/solicitar-cambio', requiereAdmin,
    validar(idParamSchema, 'params'), validar(avisoSchema),
    async (req, res, next) => {
        try {
            const r = await pool.query(
                `UPDATE circular.publicaciones p SET aviso_admin = $1
                 FROM circular.reportes r
                 WHERE r.id = $2 AND r.estado = 'abierto' AND p.id = r.publicacion_id
                 RETURNING p.id`,
                [req.body.aviso, req.params.id]
            );
            if (r.rowCount === 0) return res.status(404).json({ message: 'Reporte no encontrado.' });
            res.json({ message: 'Aviso enviado al dueño.' });
        } catch (e) { next(e); }
    }
);

router.patch('/reportes/:id/resolver', requiereAdmin, validar(idParamSchema, 'params'),
    async (req, res, next) => {
        try {
            const r = await pool.query(
                `UPDATE circular.reportes SET estado = 'resuelto'
                 WHERE id = $1 AND estado = 'abierto' RETURNING id`,
                [req.params.id]
            );
            if (r.rowCount === 0) {
                return res.status(404).json({ message: 'Reporte no encontrado.' });
            }
            res.json({ message: 'Reporte resuelto.' });
        } catch (e) { next(e); }
    }
);

module.exports = router;