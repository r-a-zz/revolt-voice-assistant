const express = require('express');
const WebSocket = require('ws');
const cors = require('cors');
const { GoogleGenerativeAI } = require('@google/generative-ai');
const http = require('http');
require('dotenv').config();

const app = express();
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

app.use(cors());
app.use(express.json());

const genAI = new GoogleGenerativeAI(process.env.GEMINI_API_KEY);

const SYSTEM_INSTRUCTION = {
  role: 'system',
  parts: [
    {
      text: `You are Rev, the voice assistant for Revolt Motors, India's leading electric motorcycle company. You should only discuss topics related to:
- Revolt Motors electric motorcycles (RV300, RV400, RV1, RV1+)
- Electric vehicle technology and benefits
- Revolt Motors services, dealerships, and support
- Sustainable transportation and eco-friendly mobility
- Company information about Revolt Motors

Keep responses conversational, enthusiastic, and focused on Revolt Motors. If asked about unrelated topics, politely redirect the conversation back to Revolt Motors and electric motorcycles.`
    }
  ]
};

wss.on('connection', (ws) => {
  console.log('Client connected');

  let model = null;
  let chat = null;
  // Track current message/result to allow interruption
  let currentResult = null;

  ws.on('message', async (message) => {
    try {
      const data = JSON.parse(message);

      if (data.type === 'start_session') {
        model = genAI.getGenerativeModel({
          model: 'gemini-2.5-flash-preview-native-audio-dialog',
          systemInstruction: SYSTEM_INSTRUCTION,
          generationConfig: {
            temperature: 0.7,
            topP: 0.9,
            topK: 40,
          },
        });

        chat = model.startChat({
          history: [],
        });

        ws.send(JSON.stringify({
          type: 'session_started',
          message: 'Voice session initialized',
        }));

      } else if (data.type === 'interrupt') {
        // Interrupt ongoing message generation
        if (currentResult && currentResult.cancel) {
          currentResult.cancel();
          ws.send(JSON.stringify({
            type: 'interrupted',
            message: 'Response interrupted by user.',
          }));
        }
      } else if (data.type === 'audio_data') {
        if (!chat) {
          ws.send(JSON.stringify({
            type: 'error',
            message: 'Session not initialized',
          }));
          return;
        }

        try {
          currentResult = await chat.sendMessage({
            inlineData: {
              mimeType: 'audio/wav',
              data: data.audio,
            },
          });

          const response = await currentResult.response;
          const text = response.text();

          ws.send(JSON.stringify({
            type: 'text_response',
            text: text,
          }));

          ws.send(JSON.stringify({
            type: 'audio_response',
            text: text,
          }));

          currentResult = null;

        } catch (error) {
          console.error('Error processing audio:', error);
          ws.send(JSON.stringify({
            type: 'error',
            message: 'Error processing audio: ' + error.message,
          }));
          currentResult = null;
        }

      } else if (data.type === 'text_message') {
        if (!chat) {
          ws.send(JSON.stringify({
            type: 'error',
            message: 'Session not initialized',
          }));
          return;
        }

        try {
          currentResult = await chat.sendMessage(data.text);
          const response = await currentResult.response;
          const text = response.text();

          ws.send(JSON.stringify({
            type: 'text_response',
            text: text,
          }));

          ws.send(JSON.stringify({
            type: 'audio_response',
            text: text,
          }));

          currentResult = null;

        } catch (error) {
          console.error('Error processing text:', error);
          ws.send(JSON.stringify({
            type: 'error',
            message: 'Error processing text: ' + error.message,
          }));
          currentResult = null;
        }
      }
    } catch (error) {
      console.error('WebSocket error:', error);
      ws.send(JSON.stringify({
        type: 'error',
        message: 'Server error: ' + error.message,
      }));
    }
  });

  ws.on('close', () => {
    console.log('Client disconnected');
  });

  ws.on('error', (error) => {
    console.error('WebSocket error:', error);
  });
});

const PORT = process.env.PORT || 3001;
server.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});
