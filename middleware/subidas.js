const multer = require('multer');

const MAX_BYTES = 3 * 1024 * 1024; // 3 MB
const MIMES = ['image/jpeg', 'image/png', 'image/webp'];

const recibir = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_BYTES, files: 1, fields: 10 },
    fileFilter: (req, file, cb) =>
        MIMES.includes(file.mimetype) ? cb(null, true) : cb(new Error('FORMATO_INVALIDO'))
}).single('imagen');

function tipoReal(buf) {
    if (buf.length < 12) return null;
    if (buf[0] === 0xFF && buf[1] === 0xD8 && buf[2] === 0xFF) return 'image/jpeg';
    if (buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A]))) {
        return 'image/png';
    }
    if (buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
        buf.subarray(8, 12).toString('ascii') === 'WEBP') {
        return 'image/webp';
    }
    return null;
}

function subirImagenPublicacion(req, res, next) {
    recibir(req, res, (error) => {
        if (error) {
            if (error.code === 'LIMIT_FILE_SIZE') {
                return res.status(413).json({ message: 'La imagen supera los 3 MB.' });
            }
            if (error.message === 'FORMATO_INVALIDO') {
                return res.status(400).json({ message: 'Solo se permiten imágenes JPG, PNG o WEBP.' });
            }
            if (error instanceof multer.MulterError) {
                return res.status(400).json({ message: 'Archivo no válido.' });
            }
            return next(error);
        }

        if (req.file) {
            const real = tipoReal(req.file.buffer);
            if (!real) {
                return res.status(400).json({ message: 'El archivo no es una imagen válida.' });
            }
            req.file.mimetype = real;
        }
        next();
    });
}

module.exports = { subirImagenPublicacion };