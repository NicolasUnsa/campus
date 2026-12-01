function crearPaginador(contenedor, alCambiar) {
    const ant = document.createElement('button');
    const sig = document.createElement('button');
    const info = document.createElement('span');
    [ant, sig].forEach(b => { b.type = 'button'; b.className = 'boton boton-secundario'; });
    ant.textContent = '← Anterior';
    sig.textContent = 'Siguiente →';
    contenedor.className = 'paginador';
    contenedor.append(ant, info, sig);
    let actual = 1, total = 1;
    ant.onclick = () => actual > 1 && alCambiar(actual - 1);
    sig.onclick = () => actual < total && alCambiar(actual + 1);
    return (pagina, paginas) => {
        actual = pagina; total = paginas;
        info.textContent = `Página ${pagina} de ${paginas}`;
        ant.disabled = pagina <= 1;
        sig.disabled = pagina >= paginas;
    };
}