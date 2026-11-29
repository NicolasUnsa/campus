const { createClient } = require('@supabase/supabase-js');
const crypto = require('crypto');

const BUCKET = process.env.SUPABASE_BUCKET;

if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY || !BUCKET) {
    throw new Error('Faltan variables de Supabase en el .env');
}

const supabase = createClient(
    process.env.SUPABASE_URL,
    process.env.SUPABASE_SERVICE_ROLE_KEY,
    { auth: { persistSession: false, autoRefreshToken: false } }
);

const EXTENSION = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' };

async function subirImagen(buffer, mime, carpeta) {
    const ruta = `${carpeta}/${crypto.randomUUID()}.${EXTENSION[mime]}`;
    const { error } = await supabase.storage
        .from(BUCKET)
        .upload(ruta, buffer, { contentType: mime, upsert: false, cacheControl: '31536000' });
    if (error) throw error;
    return supabase.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl;
}

async function borrarImagen(url) {
    if (!url) return;
    const marca = `/${BUCKET}/`;
    const i = url.indexOf(marca);
    if (i === -1) return;
    const ruta = decodeURIComponent(url.slice(i + marca.length));
    const { error } = await supabase.storage.from(BUCKET).remove([ruta]);
    if (error) console.error('No se pudo borrar la imagen:', error.message);
}

module.exports = { subirImagen, borrarImagen };