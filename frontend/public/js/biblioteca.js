let catalogo = [];
let paginaCat = 1, temporizadorBusqueda;
let esAdmin = false;

const cuerpoCatalogo = document.getElementById('tablaCatalogo');
const cuerpoPrestamos = document.getElementById('tablaPrestamos');
const cuerpoReservas = document.getElementById('tablaReservas');
const cuerpoPrestamosAdmin = document.getElementById('tablaPrestamosAdmin');
const buscadorLibros = document.getElementById('buscarLibro');
const selectLibros = document.getElementById('ejemplarLibro');
const actualizarPaginadorCat = crearPaginador(document.getElementById('paginadorCat'), cargarCatalogo);

function pintarCatalogo() {
    const lista = catalogo;

    cuerpoCatalogo.replaceChildren();
    if (lista.length === 0) {
        cuerpoCatalogo.append(filaVacia(6, 'No hay libros para mostrar.'));
        return;
    }

    lista.forEach(l => {
        const boton = l.disponibles > 0
            ? crearBoton('Pedir prestado', '', () => pedirPrestamo(l.id))
            : crearBoton('Reservar', 'boton-secundario', () => reservar(l.id));

        const botones = [boton];
        if (esAdmin) {
            botones.push(
                crearBoton('Editar', 'boton-secundario', async () => editarLibro(l)),
                crearBoton('Eliminar', 'boton-peligro', () => eliminarLibro(l))
            );
        }

        const tr = fila([l.titulo, l.autor, l.categoria || '-', l.disponibles], botones);

        const celdaPortada = document.createElement('td');
        if (l.imagen_url) {
            const img = document.createElement('img');
            img.src = l.imagen_url;
            img.alt = `Portada de ${l.titulo}`;
            img.loading = 'lazy';
            img.className = 'portada-libro';
            celdaPortada.append(img);
        } else {
            celdaPortada.textContent = '-';
        }
        tr.prepend(celdaPortada);

        cuerpoCatalogo.append(tr);
    });
}

async function cargarCatalogo(pagina = paginaCat) {
    const params = new URLSearchParams({ pagina, limite: 10, q: buscadorLibros.value.trim() });
    const r = await solicitar(`/api/biblioteca/libros?${params}`);
    if (r.datos.length === 0 && r.pagina > 1) return cargarCatalogo(r.paginas);
    catalogo = r.datos;
    paginaCat = r.pagina;
    pintarCatalogo();
    actualizarPaginadorCat(r.pagina, r.paginas);

    if (esAdmin) {
        const todos = await solicitar('/api/biblioteca/libros/lista');
        const seleccionado = selectLibros.value;
        selectLibros.replaceChildren();
        todos.forEach(l => {
            const opcion = document.createElement('option');
            opcion.value = l.id;
            opcion.textContent = l.titulo;
            selectLibros.append(opcion);
        });
        if ([...selectLibros.options].some(o => o.value === seleccionado)) selectLibros.value = seleccionado;
        await cargarEjemplares();
    }
}

async function pedirPrestamo(libroId) {
    await solicitar('/api/biblioteca/prestamos', {
        method: 'POST',
        body: JSON.stringify({ libro_id: libroId })
    });
    mostrar('Préstamo registrado. Tienes 7 días para devolverlo.', 'mensaje-exito');
    await recargarTodo();
}

async function reservar(libroId) {
    await solicitar('/api/biblioteca/reservas', {
        method: 'POST',
        body: JSON.stringify({ libro_id: libroId })
    });
    mostrar('Reserva registrada.', 'mensaje-exito');
    await cargarMisReservas();
}

async function cargarMisPrestamos() {
    const prestamos = await solicitar('/api/biblioteca/prestamos/mios');
    cuerpoPrestamos.replaceChildren();
    if (prestamos.length === 0) {
        cuerpoPrestamos.append(filaVacia(4, 'Aún no tienes préstamos.'));
        return;
    }
    prestamos.forEach(p => {
        cuerpoPrestamos.append(fila([
            p.titulo,
            formatoFecha(p.fecha_prestamo),
            formatoFecha(p.fecha_vencimiento),
            p.estado
        ]));
    });
}

async function cargarMisReservas() {
    const reservas = await solicitar('/api/biblioteca/reservas/mias');
    cuerpoReservas.replaceChildren();
    if (reservas.length === 0) {
        cuerpoReservas.append(filaVacia(4, 'No tienes reservas.'));
        return;
    }
    reservas.forEach(r => {
        const botones = [];
        if (r.estado === 'pendiente') {
            botones.push(crearBoton('Cancelar', 'boton-peligro', async () => {
                await solicitar(`/api/biblioteca/reservas/${r.id}/cancelar`, { method: 'PATCH' });
                mostrar('Reserva cancelada.', 'mensaje-exito');
                await cargarMisReservas();
            }));
        }
        cuerpoReservas.append(fila([r.titulo, formatoFecha(r.fecha_reserva), r.estado], botones));
    });
}

async function cargarPrestamosAdmin() {
    const prestamos = await solicitar('/api/biblioteca/prestamos');
    cuerpoPrestamosAdmin.replaceChildren();
    if (prestamos.length === 0) {
        cuerpoPrestamosAdmin.append(filaVacia(6, 'No hay préstamos pendientes de devolución.'));
        return;
    }
    prestamos.forEach(p => {
        const boton = crearBoton('Registrar devolución', 'boton-secundario', async () => {
            await solicitar(`/api/biblioteca/prestamos/${p.id}/devolver`, { method: 'PATCH' });
            mostrar('Devolución registrada.', 'mensaje-exito');
            await recargarTodo();
        });
        cuerpoPrestamosAdmin.append(fila([
            p.usuario, p.titulo, p.codigo, formatoFecha(p.fecha_vencimiento), p.estado
        ], [boton]));
    });
}

const formLibro = document.getElementById('formLibro');
const btnGuardarLibro = formLibro.querySelector('button[type="submit"]');
const cuerpoEjemplares = document.getElementById('tablaEjemplares');
let libroEditando = null;

const btnCancelarEdicion = crearBoton('Cancelar edición', 'boton-secundario', async () => salirEdicion());
btnCancelarEdicion.hidden = true;
btnGuardarLibro.after(btnCancelarEdicion);

function editarLibro(l) {
    libroEditando = l.id;
    document.getElementById('libroTitulo').value = l.titulo;
    document.getElementById('libroAutor').value = l.autor;
    document.getElementById('libroIsbn').value = l.isbn || '';
    document.getElementById('libroCategoria').value = l.categoria || '';
    document.getElementById('libroImagen').value = '';
    btnGuardarLibro.textContent = 'Guardar cambios';
    btnCancelarEdicion.hidden = false;
    formLibro.scrollIntoView({ behavior: 'smooth' });
    mostrar('Editando libro. Si no eliges una portada nueva, se conserva la actual.');
}

function salirEdicion() {
    libroEditando = null;
    formLibro.reset();
    btnGuardarLibro.textContent = 'Agregar libro';
    btnCancelarEdicion.hidden = true;
}

async function eliminarLibro(l) {
    if (!confirm(`¿Eliminar "${l.titulo}" junto con sus copias, reservas e historial de préstamos?`)) return;
    await solicitar(`/api/biblioteca/libros/${l.id}`, { method: 'DELETE' });
    if (libroEditando === l.id) salirEdicion();
    mostrar('Libro eliminado.', 'mensaje-exito');
    await recargarTodo();
}

async function cargarEjemplares() {
    cuerpoEjemplares.replaceChildren();
    if (!selectLibros.value) {
        cuerpoEjemplares.append(filaVacia(3, 'No hay libros en el catálogo.'));
        return;
    }
    const lista = await solicitar(`/api/biblioteca/libros/${selectLibros.value}/ejemplares`);
    if (lista.length === 0) {
        cuerpoEjemplares.append(filaVacia(3, 'Este libro aún no tiene copias.'));
        return;
    }
    lista.forEach(e => {
        const botones = [];
        if (e.estado === 'disponible') {
            botones.push(crearBoton('Eliminar', 'boton-peligro', async () => {
                if (!confirm(`¿Eliminar la copia ${e.codigo} y su historial de préstamos?`)) return;
                await solicitar(`/api/biblioteca/ejemplares/${e.id}`, { method: 'DELETE' });
                mostrar('Copia eliminada.', 'mensaje-exito');
                await recargarTodo();
            }));
        }
        cuerpoEjemplares.append(fila([e.codigo, e.estado], botones));
    });
}

selectLibros.addEventListener('change', () => {
    cargarEjemplares().catch(error => mostrar(error.message, 'mensaje-error'));
});

formLibro.addEventListener('submit', async (evento) => {
    evento.preventDefault();

    const datos = new FormData();
    datos.append('titulo', document.getElementById('libroTitulo').value);
    datos.append('autor', document.getElementById('libroAutor').value);

    const isbn = document.getElementById('libroIsbn').value.trim();
    const categoria = document.getElementById('libroCategoria').value.trim();
    if (isbn) datos.append('isbn', isbn);
    if (categoria) datos.append('categoria', categoria);

    const archivo = document.getElementById('libroImagen').files[0];
    if (archivo) {
        if (archivo.size > 3 * 1024 * 1024) {
            mostrar('La imagen no puede pesar más de 3 MB.', 'mensaje-error');
            return;
        }
        datos.append('imagen', archivo);
    }

    try {
        if (libroEditando) {
            await solicitar(`/api/biblioteca/libros/${libroEditando}`, { method: 'PATCH', body: datos });
            mostrar('Libro actualizado.', 'mensaje-exito');
        } else {
            await solicitar('/api/biblioteca/libros', { method: 'POST', body: datos });
            mostrar('Libro agregado al catálogo.', 'mensaje-exito');
        }
        salirEdicion();
        await cargarCatalogo();
    } catch (error) {
        mostrar(error.message, 'mensaje-error');
    }
});

document.getElementById('formEjemplar').addEventListener('submit', async (evento) => {
    evento.preventDefault();
    try {
        await solicitar('/api/biblioteca/ejemplares', {
            method: 'POST',
            body: JSON.stringify({
                libro_id: selectLibros.value,
                codigo: document.getElementById('ejemplarCodigo').value
            })
        });
        document.getElementById('ejemplarCodigo').value = '';
        mostrar('Copia registrada.', 'mensaje-exito');
        await cargarCatalogo();
    } catch (error) {
        mostrar(error.message, 'mensaje-error');
    }
});

buscadorLibros.addEventListener('input', () => {
    clearTimeout(temporizadorBusqueda);
    temporizadorBusqueda = setTimeout(() => cargarCatalogo(1), 300);
});

async function recargarTodo() {
    await Promise.all([cargarCatalogo(), cargarMisPrestamos(), cargarMisReservas()]);
    if (esAdmin) await cargarPrestamosAdmin();
}

(async () => {
    try {
        const yo = await solicitar('/api/auth/me');
        esAdmin = yo.usuario.rol === 'admin';
        document.getElementById('panelAdmin').hidden = !esAdmin;
        await recargarTodo();
    } catch (error) {
        mostrar(error.message, 'mensaje-error');
    }
})();