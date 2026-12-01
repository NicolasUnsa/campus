let miId = null;
let esAdmin = false;
let publicaciones = [];
let paginaPub = 1, publicacionEditando = null, chatSolicitud = null, temporizadorChat, temporizadorBusqueda;

const listaPub = document.getElementById('listaPublicaciones');
const buscadorPub = document.getElementById('buscarPub');
const filtroTipo = document.getElementById('filtroTipo');
const cuerpoMias = document.getElementById('tablaMias');
const cuerpoRecibidas = document.getElementById('tablaRecibidas');
const cuerpoEnviadas = document.getElementById('tablaEnviadas');
const cuerpoReportes = document.getElementById('tablaReportes');
const actualizarPaginadorPub = crearPaginador(document.getElementById('paginadorPub'), cargarPublicaciones);

const NOMBRE_TIPO = { venta: 'Venta', intercambio: 'Intercambio', donacion: 'Donación' };

function textoPrecio(p) {
    if (p.tipo === 'venta') return `S/ ${Number(p.precio).toFixed(2)}`;
    if (p.tipo === 'donacion') return 'Gratis';
    return 'A cambio de otro material';
}

function crearTarjeta(p) {
    const tarjeta = document.createElement('article');
    tarjeta.className = 'publicacion';

    const etiqueta = document.createElement('span');
    etiqueta.className = `etiqueta etiqueta-${p.tipo}`;
    etiqueta.textContent = NOMBRE_TIPO[p.tipo];

    const titulo = document.createElement('h3');
    titulo.textContent = p.titulo;

    const precio = document.createElement('p');
    precio.className = 'precio';
    precio.textContent = textoPrecio(p);

    const detalle = document.createElement('p');
    detalle.className = 'detalle';
    detalle.textContent = `Por ${p.vendedor} · ${p.categoria || 'Sin categoría'} · ${p.condicion || 'condición sin especificar'}`;

    tarjeta.append(etiqueta, titulo, precio, detalle);

    if (p.descripcion) {
        const descripcion = document.createElement('p');
        descripcion.textContent = p.descripcion;
        tarjeta.append(descripcion);
    }

    const acciones = document.createElement('div');
    acciones.className = 'acciones';

    if (p.usuario_id === miId) {
        const propia = document.createElement('span');
        propia.className = 'detalle';
        propia.textContent = '(tu publicación)';
        acciones.append(propia);
    } else {
        acciones.append(
            crearBoton('Solicitar', '', () => solicitarMaterial(p.id)),
            crearBoton('Reportar', 'boton-secundario', () => reportarMaterial(p.id))
        );
    }

    if (esAdmin && p.usuario_id !== miId) {
        acciones.append(crearBoton('Eliminar', 'boton-peligro', async () => {
            if (!confirm(`¿Eliminar la publicación "${p.titulo}"?`)) return;
            await solicitar(`/api/circular/publicaciones/${p.id}`, { method: 'DELETE' });
            mostrar('Publicación eliminada.', 'mensaje-exito');
            await recargarTodo();
        }));
    }

    tarjeta.append(acciones);

    if (p.imagen_url) {
    const img = document.createElement('img');
    img.src = p.imagen_url;
    img.alt = p.titulo;
    img.loading = 'lazy';
    img.className = 'publicacion-img';
    tarjeta.prepend(img);
    }

    return tarjeta;
}

function pintarPublicaciones() {
    listaPub.replaceChildren();
    if (publicaciones.length === 0) {
        const vacio = document.createElement('p');
        vacio.className = 'texto-secundario';
        vacio.textContent = 'No hay materiales disponibles con esos filtros.';
        listaPub.append(vacio);
        return;
    }
    publicaciones.forEach(p => listaPub.append(crearTarjeta(p)));
}

async function cargarPublicaciones(pagina = 1) {
    const params = new URLSearchParams({ pagina, limite: 9, q: buscadorPub.value.trim(), tipo: filtroTipo.value });
    const r = await solicitar(`/api/circular/publicaciones?${params}`);
    if (r.datos.length === 0 && r.pagina > 1) return cargarPublicaciones(r.paginas);
    publicaciones = r.datos;
    paginaPub = r.pagina;
    pintarPublicaciones();
    actualizarPaginadorPub(r.pagina, r.paginas);
}

async function solicitarMaterial(id) {
    const mensaje = prompt('Mensaje para el vendedor (opcional):');
    if (mensaje === null) return;
    const cuerpo = {};
    if (mensaje.trim()) cuerpo.mensaje = mensaje.trim();

    await solicitar(`/api/circular/publicaciones/${id}/solicitudes`, {
        method: 'POST',
        body: JSON.stringify(cuerpo)
    });
    mostrar('Solicitud enviada. El dueño te responderá pronto.', 'mensaje-exito');
    await cargarEnviadas();
}

async function reportarMaterial(id) {
    const motivo = prompt('¿Por qué reportas esta publicación? (mínimo 5 caracteres)');
    if (motivo === null) return;

    const r = await solicitar(`/api/circular/publicaciones/${id}/reportes`, {
        method: 'POST',
        body: JSON.stringify({ motivo })
    });
    mostrar(r.message, 'mensaje-exito');
    if (esAdmin) await cargarReportes();
}

async function cargarMias() {
    const lista = await solicitar('/api/circular/publicaciones/mias');
    cuerpoMias.replaceChildren();
    if (lista.length === 0) {
        cuerpoMias.append(filaVacia(5, 'Aún no has publicado nada.'));
        return;
    }
    lista.forEach(p => {
        const botones = [];
        if (p.estado === 'disponible') {
            botones.push(crearBoton('Editar', 'boton-secundario', () => editarPublicacion(p)));
        }
        botones.push(crearBoton('Eliminar', 'boton-peligro', async () => {
            if (!confirm(`¿Eliminar "${p.titulo}"?`)) return;
            await solicitar(`/api/circular/publicaciones/${p.id}`, { method: 'DELETE' });
            mostrar('Publicación eliminada.', 'mensaje-exito');
            await recargarTodo();
        }));
        const estado = p.aviso_admin ? `${p.estado} ⚠ El admin pide cambios: ${p.aviso_admin}` : p.estado;
        cuerpoMias.append(fila([p.titulo, NOMBRE_TIPO[p.tipo], estado, formatoFecha(p.fecha_publicacion)], botones));
    });
}

function botonesSolicitud(s, esVendedor) {
    const botones = [];
    if (s.estado === 'pendiente' || (s.estado === 'aceptada' && s.estado_pub !== 'entregado')) {
        botones.push(crearBoton('Chat', 'boton-secundario', () => abrirChat(s)));
    }
    if (s.estado === 'aceptada' && s.estado_pub === 'reservado') {
        const yaConfirme = esVendedor ? s.entregado_vendedor : s.recibido_solicitante;
        if (!yaConfirme) {
            botones.push(crearBoton(esVendedor ? 'Marcar entregado' : 'Confirmar recibido', '', () => confirmarEntrega(s.id)));
        }
    }
    return botones;
}

function textoEstado(s) {
    if (s.estado === 'aceptada' && s.estado_pub === 'entregado') return 'entregado ✔';
    if (s.estado === 'aceptada') {
        return `aceptada (vendedor: ${s.entregado_vendedor ? 'entregó' : 'pendiente'} · comprador: ${s.recibido_solicitante ? 'recibió' : 'pendiente'})`;
    }
    return s.estado;
}

async function confirmarEntrega(id) {
    const r = await solicitar(`/api/circular/solicitudes/${id}/confirmar`, { method: 'PATCH' });
    mostrar(r.message, 'mensaje-exito');
    if (r.completo && chatSolicitud === id) cerrarChat();
    await recargarTodo();
}

const panelChat = document.getElementById('panelChat');
const chatMensajes = document.getElementById('chatMensajes');

function abrirChat(s) {
    chatSolicitud = s.id;
    document.getElementById('chatTitulo').textContent = `Chat · ${s.titulo}`;
    panelChat.hidden = false;
    panelChat.scrollIntoView({ behavior: 'smooth' });
    cargarChat();
    clearInterval(temporizadorChat);
    temporizadorChat = setInterval(cargarChat, 20000);
}

function cerrarChat() {
    chatSolicitud = null;
    clearInterval(temporizadorChat);
    panelChat.hidden = true;
    chatMensajes.replaceChildren();
}

async function cargarChat() {
    if (!chatSolicitud) return;
    try {
        const lista = await solicitar(`/api/circular/solicitudes/${chatSolicitud}/mensajes`);
        chatMensajes.replaceChildren();
        lista.forEach(m => {
            const p = document.createElement('p');
            const mio = m.emisor_id === miId;
            p.className = mio ? 'chat-mio' : 'chat-otro';
            p.textContent = `${mio ? 'Tú' : m.emisor}: ${m.texto}`;
            chatMensajes.append(p);
        });
        chatMensajes.scrollTop = chatMensajes.scrollHeight;
    } catch (error) {
        cerrarChat();
        mostrar(error.message, 'mensaje-error');
    }
}

document.getElementById('formChat').addEventListener('submit', async (e) => {
    e.preventDefault();
    const campo = document.getElementById('chatTexto');
    try {
        await solicitar(`/api/circular/solicitudes/${chatSolicitud}/mensajes`, {
            method: 'POST', body: JSON.stringify({ texto: campo.value })
        });
        campo.value = '';
        await cargarChat();
    } catch (error) { mostrar(error.message, 'mensaje-error'); }
});
document.getElementById('btnCerrarChat').addEventListener('click', cerrarChat);

async function responder(id, estado) {
    await solicitar(`/api/circular/solicitudes/${id}`, {
        method: 'PATCH',
        body: JSON.stringify({ estado })
    });
    mostrar(`Solicitud ${estado}.`, 'mensaje-exito');
    await recargarTodo();
}

async function cargarRecibidas() {
    const lista = await solicitar('/api/circular/solicitudes/recibidas');
    cuerpoRecibidas.replaceChildren();
    if (lista.length === 0) {
        cuerpoRecibidas.append(filaVacia(5, 'No has recibido solicitudes.'));
        return;
    }
    lista.forEach(s => {
        const botones = botonesSolicitud(s, true);
        if (s.estado === 'pendiente') {
            botones.unshift(
                crearBoton('Aceptar', '', () => responder(s.id, 'aceptada')),
                crearBoton('Rechazar', 'boton-peligro', () => responder(s.id, 'rechazada'))
            );
        }
        cuerpoRecibidas.append(fila([s.titulo, s.solicitante, s.mensaje || '-', textoEstado(s)], botones));
    });
}

async function calificar(id) {
    const entrada = prompt('Califica al vendedor del 1 al 5:');
    if (entrada === null) return;

    await solicitar(`/api/circular/solicitudes/${id}/calificar`, {
        method: 'POST',
        body: JSON.stringify({ puntaje: entrada })
    });
    mostrar('Gracias por tu calificación.', 'mensaje-exito');
    await cargarEnviadas();
}

async function cargarEnviadas() {
    const lista = await solicitar('/api/circular/solicitudes/enviadas');
    cuerpoEnviadas.replaceChildren();
    if (lista.length === 0) {
        cuerpoEnviadas.append(filaVacia(5, 'No has enviado solicitudes.'));
        return;
    }
    lista.forEach(s => {
        const botones = botonesSolicitud(s, false);
        if (s.estado === 'aceptada' && !s.calificada) {
            botones.push(crearBoton('Calificar', 'boton-secundario', () => calificar(s.id)));
        }
        cuerpoEnviadas.append(fila([s.titulo, s.vendedor, formatoFecha(s.fecha), textoEstado(s)], botones));
    });
}

async function cargarReportes() {
    const lista = await solicitar('/api/circular/reportes');
    cuerpoReportes.replaceChildren();
    if (lista.length === 0) {
        cuerpoReportes.append(filaVacia(4, 'No hay reportes abiertos.'));
        return;
    }
    lista.forEach(r => {
        const detalle = document.createElement('tr');
        detalle.hidden = true;
        const celda = document.createElement('td');
        celda.colSpan = 4;
        const info = document.createElement('p');
        info.style.whiteSpace = 'pre-line';
        info.textContent = `${NOMBRE_TIPO[r.tipo]} · ${textoPrecio(r)} · ${r.categoria || 'Sin categoría'} · ${r.condicion || 'condición sin especificar'}\n${r.descripcion || '(sin descripción)'}${r.aviso_admin ? `\nAviso enviado al dueño: ${r.aviso_admin}` : ''}`;
        celda.append(info);
        if (r.imagen_url) {
            const img = document.createElement('img');
            img.src = r.imagen_url; img.alt = r.titulo; img.className = 'publicacion-img';
            celda.append(img);
        }
        detalle.append(celda);

        const ver = crearBoton('Ver publicación', 'boton-secundario', () => { detalle.hidden = !detalle.hidden; });
        const pedir = crearBoton('Pedir modificación', 'boton-secundario', async () => {
            const aviso = prompt('¿Qué debe corregir el dueño? (mínimo 5 caracteres)');
            if (aviso === null) return;
            const res = await solicitar(`/api/circular/reportes/${r.id}/solicitar-cambio`, {
                method: 'PATCH', body: JSON.stringify({ aviso })
            });
            mostrar(res.message, 'mensaje-exito');
            await cargarReportes();
        });
        const resolver = crearBoton('Marcar resuelto', 'boton-secundario', async () => {
            await solicitar(`/api/circular/reportes/${r.id}/resolver`, { method: 'PATCH' });
            mostrar('Reporte resuelto.', 'mensaje-exito');
            await cargarReportes();
        });
        const quitar = crearBoton('Quitar publicación', 'boton-peligro', async () => {
            if (!confirm(`¿Eliminar la publicación "${r.titulo}"?`)) return;
            await solicitar(`/api/circular/publicaciones/${r.publicacion_id}`, { method: 'DELETE' });
            mostrar('Publicación eliminada.', 'mensaje-exito');
            await recargarTodo();
        });
        cuerpoReportes.append(fila([`${r.titulo} (de ${r.vendedor})`, r.reportado_por, r.motivo], [ver, pedir, resolver, quitar]), detalle);
    });
}

const campoPrecio = document.getElementById('campoPrecio');
const selectTipo = document.getElementById('pubTipo');

function actualizarCampoPrecio() {
    campoPrecio.hidden = selectTipo.value !== 'venta';
}
selectTipo.addEventListener('change', actualizarCampoPrecio);
actualizarCampoPrecio();

const btnPublicar = document.getElementById('btnPublicar');
const btnCancelarPub = document.getElementById('btnCancelarPub');

function editarPublicacion(p) {
    publicacionEditando = p.id;
    document.getElementById('pubTitulo').value = p.titulo;
    selectTipo.value = p.tipo;
    document.getElementById('pubPrecio').value = p.precio ?? '';
    document.getElementById('pubCategoria').value = p.categoria || '';
    document.getElementById('pubCondicion').value = p.condicion || '';
    document.getElementById('pubDescripcion').value = p.descripcion || '';
    document.getElementById('pubImagen').value = '';
    actualizarCampoPrecio();
    btnPublicar.textContent = 'Guardar cambios';
    btnCancelarPub.hidden = false;
    document.getElementById('formPublicacion').scrollIntoView({ behavior: 'smooth' });
    mostrar('Editando publicación. Si no eliges foto nueva, se conserva la actual.');
}

function salirEdicion() {
    publicacionEditando = null;
    document.getElementById('formPublicacion').reset();
    actualizarCampoPrecio();
    btnPublicar.textContent = 'Publicar';
    btnCancelarPub.hidden = true;
}
btnCancelarPub.addEventListener('click', salirEdicion);

document.getElementById('formPublicacion').addEventListener('submit', async (evento) => {
    evento.preventDefault();

    const datos = new FormData();
    datos.append('titulo', document.getElementById('pubTitulo').value);
    datos.append('tipo', selectTipo.value);

    const descripcion = document.getElementById('pubDescripcion').value.trim();
    const categoria = document.getElementById('pubCategoria').value.trim();
    const condicion = document.getElementById('pubCondicion').value;
    const precio = document.getElementById('pubPrecio').value;

    if (descripcion) datos.append('descripcion', descripcion);
    if (categoria) datos.append('categoria', categoria);
    if (condicion) datos.append('condicion', condicion);
    if (selectTipo.value === 'venta' && precio !== '') datos.append('precio', precio);

    const archivo = document.getElementById('pubImagen').files[0];
    if (archivo) {
        if (archivo.size > 3 * 1024 * 1024) {
            mostrar('La imagen no puede pesar más de 3 MB.', 'mensaje-error');
            return;
        }
        datos.append('imagen', archivo);
    }

    try {
        const editando = publicacionEditando;
        if (editando) {
            await solicitar(`/api/circular/publicaciones/${editando}`, { method: 'PATCH', body: datos });
        } else {
            await solicitar('/api/circular/publicaciones', { method: 'POST', body: datos });
        }
        salirEdicion();
        mostrar(editando ? 'Publicación actualizada.' : 'Material publicado.', 'mensaje-exito');
        await Promise.all([cargarPublicaciones(paginaPub), cargarMias()]);
    } catch (error) {
        mostrar(error.message, 'mensaje-error');
    }
});

buscadorPub.addEventListener('input', () => {
    clearTimeout(temporizadorBusqueda);
    temporizadorBusqueda = setTimeout(() => cargarPublicaciones(1), 300);
});
filtroTipo.addEventListener('change', () => cargarPublicaciones(1));

async function recargarTodo() {
    await Promise.all([cargarPublicaciones(), cargarMias(), cargarRecibidas(), cargarEnviadas()]);
    if (esAdmin) await cargarReportes();
}

(async () => {
    try {
        const yo = await solicitar('/api/auth/me');
        miId = yo.usuario.id;
        esAdmin = yo.usuario.rol === 'admin';
        document.getElementById('panelAdmin').hidden = !esAdmin;
        await recargarTodo();
    } catch (error) {
        mostrar(error.message, 'mensaje-error');
    }
})();