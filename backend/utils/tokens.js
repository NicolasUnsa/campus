const jwt = require('jsonwebtoken');
const crypto = require('crypto');

const SECRET = process.env.JWT_SECRET;

if (!SECRET || SECRET.length < 32) {
    throw new Error('JWT_SECRET debe tener al menos 32 caracteres.');
}
if (SECRET === process.env.SESSION_SECRET) {
    throw new Error('JWT_SECRET debe ser distinto de SESSION_SECRET.');
}

function firmar(payload, proposito, expiraEn) {
    return jwt.sign({ ...payload, prop: proposito }, SECRET, {
        algorithm: 'HS256',
        expiresIn: expiraEn,
        issuer: 'campus'
    });
}

// Lanza error si el token está vencido, alterado o es de otro propósito
function verificar(token, proposito) {
    const datos = jwt.verify(token, SECRET, { algorithms: ['HS256'], issuer: 'campus' });
    if (datos.prop !== proposito) throw new Error('Token de otro propósito');
    return datos;
}

// Huella del hash actual: si la contraseña cambia, el enlace deja de servir (uso único)
const huella = (hash) => crypto.createHash('sha256').update(hash).digest('hex').slice(0, 16);

module.exports = { firmar, verificar, huella };