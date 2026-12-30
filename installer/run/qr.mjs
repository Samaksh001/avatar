// node qr.mjs <text> <picture file>
import QRCode from 'qrcode';
await QRCode.toFile(process.argv[3], process.argv[2], { width: 440, margin: 1, color: { dark: '#1f2330' } });
