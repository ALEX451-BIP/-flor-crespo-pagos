const express = require('express');
const mercadopago = require('mercadopago');
const cors = require('cors');
const bodyParser = require('body-parser');
const admin = require('firebase-admin');

// Inicializar Firebase Admin con la cuenta de servicio
const serviceAccount = require('./firebase-service-account.json'); // Descargar de Firebase

admin.initializeApp({
  credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

const app = express();
app.use(cors());
app.use(bodyParser.json());

// Configurar Mercado Pago con tu Access Token
mercadopago.configure({
  access_token: 'APP_USR-931962364367132-031816-66b2f130e311db8c2993204b5ec44104-3277227002' // ← TU ACCESS TOKEN
});

// Endpoint para crear preferencia
app.post('/crear-preferencia', async (req, res) => {
  try {
    const { turnoId, monto, descripcion } = req.body;

    // Validar que el turno existe
    const turnoRef = db.collection('turnos').doc(turnoId);
    const turnoSnap = await turnoRef.get();
    if (!turnoSnap.exists) {
      return res.status(404).json({ error: 'Turno no encontrado' });
    }

    const preference = {
      items: [
        {
          title: descripcion || 'Seña para turno',
          unit_price: Number(monto),
          quantity: 1,
        }
      ],
      back_urls: {
        success: 'https://tusitio.netlify.app/pago-exitoso.html', // Cambia por tu URL
        failure: 'https://tusitio.netlify.app/pago-fallido.html',
        pending: 'https://tusitio.netlify.app/pago-pendiente.html'
      },
      auto_return: 'approved',
      metadata: {
        turnoId: turnoId
      }
    };

    const response = await mercadopago.preferences.create(preference);
    res.json({ init_point: response.body.init_point, id: response.body.id });
  } catch (error) {
    console.error('Error creando preferencia:', error);
    res.status(500).json({ error: 'Error interno' });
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

    if (status === 'approved' && metadata && metadata.turnoId) {
      await db.collection('turnos').doc(metadata.turnoId).update({
        pagado: true,
        pagoId: paymentId,
        fechaPago: new Date().toISOString()
      });
      console.log('Turno actualizado:', metadata.turnoId);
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