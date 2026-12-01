const tabla = document.getElementById('tablaUsuarios');
const mensajeAdmin = document.getElementById('mensaje');
let miId = null;
let paginaUsr = 1, temporizador;
const buscadorUsr = document.getElementById('buscarUsuario');
const actualizarPaginadorUsr = crearPaginador(document.getElementById('paginadorUsr'), cargarUsuarios);

function mostrar(texto, tipo = '') {
    mensajeAdmin.textContent = texto;
    mensajeAdmin.className = `mensaje ${tipo}`;
}

async function solicitar(url, opciones = {}) {
    const response = await fetch(url, {
        credentials: 'same-origin',
        ...opciones,
        headers: {
            ...(opciones.body ? { 'Content-Type': 'application/json' } : {}),
            ...opciones.headers
        }
    });
    const data = await response.json().catch(() => ({}));
    if (response.status === 401 || response.status === 403) {
        window.location.replace('/');
        throw new Error('No tienes acceso.');
    }
    if (!response.ok) {
        throw new Error(data.errores?.[0]?.mensaje || data.message || 'Error en la solicitud.');
    }
    return data;
}

function crearBoton(texto, clase, accion) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = `boton ${clase}`;
    b.textContent = texto;
    b.addEventListener('click', async () => {
        try {
            await accion();
        } catch (error) {
            mostrar(error.message, 'mensaje-error');
        }
    });
    return b;
}

async function cambiarEstado(id, estado) {
    await solicitar(`/api/admin/usuarios/${id}/estado`, {
        method: 'PATCH',
        body: JSON.stringify({ estado })
    });
    mostrar(`Cuenta ${estado === 'activo' ? 'activada' : 'suspendida'}.`, 'mensaje-exito');
    await cargarUsuarios();
}

async function eliminarUsuario(id, nombre) {
    if (!confirm(`¿Eliminar la cuenta de "${nombre}"? Esta acción no se puede deshacer.`)) return;
    await solicitar(`/api/admin/usuarios/${id}`, { method: 'DELETE' });
    mostrar('Cuenta eliminada.', 'mensaje-exito');
    await cargarUsuarios();
}

async function generarEnlaceClave(id) {
    const r = await solicitar(`/api/admin/usuarios/${id}/enlace-reset`, { method: 'POST' });
    prompt(`Copia este enlace y pásaselo al usuario (vence en ${r.expira}):`, r.enlace);
    mostrar('Enlace generado.', 'mensaje-exito');
}

async function cargarUsuarios(pagina = paginaUsr) {
    const params = new URLSearchParams({ pagina, limite: 10, q: buscadorUsr.value.trim() });
    const r = await solicitar(`/api/admin/usuarios?${params}`);
    if (r.datos.length === 0 && r.pagina > 1) return cargarUsuarios(r.paginas);
    paginaUsr = r.pagina;
    actualizarPaginadorUsr(r.pagina, r.paginas);
    tabla.replaceChildren();

    if (r.datos.length === 0) {
        const vacia = document.createElement('tr');
        const celda = document.createElement('td');
        celda.colSpan = 9;
        celda.textContent = 'No se encontraron usuarios.';
        vacia.append(celda);
        tabla.append(vacia);
        return;
    }

    r.datos.forEach(u => {
        const fila = document.createElement('tr');
        [
            u.id,
            u.cui || '-',
            `${u.nombres ?? ''} ${u.apellidos ?? ''}`.trim() || '-',
            u.usuario,
            u.correo,
            u.rol,
            u.estado,
            new Date(u.fecha_creacion).toLocaleDateString('es-PE')
        ].forEach(valor => {
            const celda = document.createElement('td');
            celda.textContent = valor;
            fila.append(celda);
        });

        const acciones = document.createElement('td');
        if (u.id === miId) {
            acciones.textContent = '(tu cuenta)';
        } else {
            if (u.estado === 'activo') {
                acciones.append(crearBoton('Suspender', 'boton-secundario', () => cambiarEstado(u.id, 'suspendido')));
            } else {
                acciones.append(crearBoton('Activar', 'boton-secundario', () => cambiarEstado(u.id, 'activo')));
            }
            acciones.append(crearBoton('Enlace de clave', 'boton-secundario', () => generarEnlaceClave(u.id)));
            acciones.append(crearBoton('Eliminar', 'boton-peligro', () => eliminarUsuario(u.id, u.usuario)));
        }
        fila.append(acciones);
        tabla.append(fila);
    });
}

buscadorUsr.addEventListener('input', () => {
    clearTimeout(temporizador);
    temporizador = setTimeout(() => cargarUsuarios(1), 300);
});

document.getElementById('btnCerrarSesion').addEventListener('click', async () => {
    await fetch('/logout', { method: 'POST', credentials: 'same-origin' });
    window.location.replace('/');
});

(async () => {
    try {
        const yo = await solicitar('/api/auth/me');
        miId = yo.usuario.id;
        await cargarUsuarios();
    } catch (error) {
        mostrar(error.message, 'mensaje-error');
    }
})();