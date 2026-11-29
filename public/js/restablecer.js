const token = new URLSearchParams(window.location.search).get('token');
if (!token) mostrar('Enlace incompleto. Pide uno nuevo a un administrador.', 'mensaje-error');

document.getElementById('formRestablecer').addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
        const r = await solicitar('/restablecer', {
            method: 'POST',
            body: JSON.stringify({
                token,
                password: document.getElementById('password').value,
                confirmarPassword: document.getElementById('confirmarPassword').value
            })
        });
        mostrar(r.message, 'mensaje-exito');
        setTimeout(() => window.location.replace('/'), 2000);
    } catch (error) {
        mostrar(error.message, 'mensaje-error');
    }
});