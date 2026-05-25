const { 
    makeWASocket, 
    useMultiFileAuthState, 
    DisconnectReason 
} = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const pino = require('pino');
const qrcode = require('qrcode-terminal');

// Pengaturan Utama
const OWNER_NUMBER = "628984774893@s.whatsapp.net"; // Ganti dengan nomor WhatsApp Anda
const DELAY_KIRIM = 5000; // Jeda waktu kirim pesan (5000 milidetik = 5 detik)

// Fungsi untuk memberikan jeda waktu (delay) agar tidak mudah terblokir
const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

async function startBot() {
    const { state, saveCreds } = await useMultiFileAuthState('session_auth');
    
    const sock = makeWASocket({
        logger: pino({ level: 'silent' }),
        auth: state,
        printQRInTerminal: true // Menampilkan QR di log server untuk scan via iPhone/PC
    });

    sock.ev.on('creds.update', saveCreds);

    sock.ev.on('connection.update', (update) => {
        const { connection, lastDisconnect, qr } = update;
        if (qr) {
            qrcode.generate(qr, { small: true });
            console.log("=> Silakan scan QR Code di atas untuk menyambungkan bot.");
        }
        if (connection === 'close') {
            const shouldReconnect = (lastDisconnect.error instanceof Boom) ? 
                lastDisconnect.error.output.statusCode !== DisconnectReason.loggedOut : true;
            console.log('Koneksi terputus. Mencoba menghubungkan kembali...', shouldReconnect);
            if (shouldReconnect) startBot();
        } else if (connection === 'open') {
            console.log('=> Bot WhatsApp Berhasil Terhubung dan Aktif!');
        }
    });

    // Membaca Pesan Masuk
    sock.ev.on('messages.upsert', async (chatUpdate) => {
        try {
            const m = chatUpdate.messages[0];
            if (!m.message) return;
            
            const from = m.key.remoteJid;
            const type = Object.keys(m.message)[0];
            const content = JSON.stringify(m.message);
            
            // Mengambil teks dari berbagai jenis pesan teks
            let body = (type === 'conversation') ? m.message.conversation : 
                       (type === 'extendedTextMessage') ? m.message.extendedTextMessage.text : '';
            
            // Validasi apakah pengirim adalah Owner bot
            const isOwner = from === OWNER_NUMBER || m.key.fromMe;
            
            // Batasi hanya Owner yang bisa mengeksekusi perintah JPM & Broadcast
            if (!isOwner) return;

            // Perintah 1: Fitur JPM (Jasa Push Member / Kirim ke Semua Kontak Pribadi)
            if (body.startsWith('.jpm ')) {
                const teksPromosi = body.slice(5);
                await sock.sendMessage(from, { text: `[PROSES] Memulai JPM ke semua kontak chat...` });
                
                // Mengambil daftar riwayat chat pribadi yang ada di database bot
                const storeChats = await sock.store?.chats?.all() || [];
                const privateChats = storeChats.filter(c => c.id.endsWith('@s.whatsapp.net'));

                if (privateChats.length === 0) {
                    return await sock.sendMessage(from, { text: `[GAGAL] Tidak ditemukan riwayat chat pribadi.` });
                }

                for (let chat of privateChats) {
                    await sock.sendMessage(chat.id, { text: teksPromosi });
                    await delay(DELAY_KIRIM); // Menjalankan jeda aman
                }
                
                await sock.sendMessage(from, { text: `[SUKSES] JPM selesai dikirim ke ${privateChats.length} kontak.` });
            }

            // Perintah 2: Fitur SWGRUP (Kirim Promosi Massal ke Semua Grup Tempat Bot Bergabung)
            if (body.startsWith('.swgrup ')) {
                const teksPromosiGrup = body.slice(8);
                await sock.sendMessage(from, { text: `[PROSES] Memulai broadcast pesan ke seluruh grup...` });

                // Mengambil daftar grup yang diikuti oleh nomor bot
                const getGroups = await sock.groupFetchAllParticipating();
                const groupIds = Object.keys(getGroups);

                if (groupIds.length === 0) {
                    return await sock.sendMessage(from, { text: `[GAGAL] Bot belum bergabung di grup manapun.` });
                }

                for (let id of groupIds) {
                    await sock.sendMessage(id, { text: teksPromosiGrup });
                    await delay(DELAY_KIRIM); // Menjalankan jeda aman
                }

                await sock.sendMessage(from, { text: `[SUKSES] Pesan berhasil diposting ke ${groupIds.length} grup.` });
            }

        } catch (err) {
            console.error("Error pada pemrosesan pesan:", err);
        }
    });
}

startBot();
