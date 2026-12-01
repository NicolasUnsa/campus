function leerPagina(query, maxLimite = 50, porDefecto = 10) {
    const pagina = Math.max(parseInt(query.pagina) || 1, 1);
    const limite = Math.min(Math.max(parseInt(query.limite) || porDefecto, 1), maxLimite);
    return { pagina, limite, offset: (pagina - 1) * limite };
}
function respuestaPagina(datos, total, pagina, limite) {
    return { datos, total, pagina, paginas: Math.max(Math.ceil(total / limite), 1) };
}
module.exports = { leerPagina, respuestaPagina };