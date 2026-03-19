const express = require('express');
const mercadopago = require('mercadopago');
const cors = require('cors');
const bodyParser = require('body-parser');
const admin = require('firebase-admin');

// Inicializar Firebase Admin con variables de entorno
const serviceAccount = {
  type: "service_account",
  project_id: process.env.FIREBASE_PROJECT_ID,
  private_key_id: process.env.FIREBASE_PRIVATE_KEY_ID,
  private_key: process.env.FIREBASE_PRIVATE_KEY.replace(/\\n/g, '\n'),
  client_email: process.env.FIREBASE_CLIENT_EMAIL,
  client_id: process.env.FIREBASE_CLIENT_ID,
  auth_uri: "https://accounts.google.com/o/oauth2/auth",
  token_uri: "https://oauth2.googleapis.com/token",
  auth_provider_x509_cert_url: "https://www.googleapis.com/oauth2/v1/certs",
  client_x509_cert_url: process.env.FIREBASE_CLIENT_CERT_URL
};

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Configurar Mercado Pago con Access Token desde variable de entorno
mercadopago.configure({
  access_token: process.env.MP_ACCESS_TOKEN
});

// Precios de servicios (en pesos argentinos)
const PRECIOS = {
  'Tintura de raíces (1:20h)': 2000,
  'Raíces + nutri + corte (1:50h)': 3000,
  'Babylights/Balayage (4-6h)': 6000,
  'Corte + nutri + brushing (1:30h)': 2500,
  'Tintura completa + brushing + nutrición (2h)': 4000,
  'Alisado (2-2:30h)': 5000,
  'Tratamiento botox/keratina (1:30-2h)': 3500,
  'Peinado de fiesta (1-1:30h)': 2200
};

// Endpoint para crear preferencia de pago (seña)
app.post('/crear-preferencia', async (req, res) => {
  try {
    const { nombre, telefono, servicio, fecha, hora } = req.body;

    // Validar que el servicio existe
    const precioTotal = PRECIOS[servicio];
    if (!precioTotal) {
      return res.status(400).json({ error: 'Servicio no válido' });
    }

    const montoSeña = Math.round(precioTotal / 2); // 50%

    const preference = {
      items: [
        {
          title: `Seña para ${servicio}`,
          unit_price: montoSeña,
          quantity: 1,
        }
      ],
      back_urls: {
        success: process.env.SUCCESS_URL || 'https://tusitio.netlify.app/pago-exitoso.html',
        failure: process.env.FAILURE_URL || 'https://tusitio.netlify.app/pago-fallido.html',
        pending: process.env.PENDING_URL || 'https://tusitio.netlify.app/pago-pendiente.html'
      },
      auto_return: 'approved',
      metadata: {
        nombre,
        telefono,
        servicio,
        fecha,
        hora,
        montoSeña: String(montoSeña),
        precioTotal: String(precioTotal)
      }
    };

    const response = await mercadopago.preferences.create(preference);
    res.json({ init_point: response.body.init_point, id: response.body.id });
  } catch (error) {
    console.error('Error creando preferencia:', error);
    res.status(500).json({ error: 'Error interno al crear preferencia' });
  }
});

// Webhook para notificaciones de pago
app.post('/webhook', async (req, res) => {
  const paymentId = req.query.id || req.body.id;
  if (!paymentId) return res.sendStatus(400);

  try {
    const payment = await mercadopago.payment.findById(paymentId);
    const { status, metadata } = payment.body;

    console.log('Pago recibido:', paymentId, 'Estado:', status);

    if (status === 'approved' && metadata) {
      // Crear el turno en Firestore con los datos de metadata
      const { nombre, telefono, servicio, fecha, hora, montoSeña, precioTotal } = metadata;
      
      const nuevoTurno = {
        nombre,
        telefono,
        servicio,
        fecha,
        hora,
        estado: 'pendiente',
        pagado: true,
        montoSeña: Number(montoSeña),
        precioTotal: Number(precioTotal),
        pagoId: paymentId,
        fechaPago: new Date().toISOString(),
        createdAt: new Date().toISOString()
      };

      const docRef = await db.collection('turnos').add(nuevoTurno);
      console.log('Turno creado con ID:', docRef.id);
    }
    res.sendStatus(200);
  } catch (error) {
    console.error('Error en webhook:', error);
    res.sendStatus(500);
  }
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log(`Servidor corriendo en puerto ${PORT}`);
});
