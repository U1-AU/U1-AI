import express from 'express';
import { deleteImage, imageMakers, listImages, readImage } from '../images.js';

export const imagesRoutes = express.Router();

/** What can make pictures right now: an app on this computer, and OpenAI with the person's key. */
imagesRoutes.get('/api/images/makers', async (_req, res) => {
  res.json({ makers: await imageMakers() });
});

imagesRoutes.get('/api/images', (_req, res) => {
  res.json({ images: listImages() });
});

imagesRoutes.get('/api/images/:id', (req, res) => {
  const image = readImage(req.params.id);
  if (!image) {
    res.status(404).json({ error: 'This picture was deleted.' });
    return;
  }
  res.type(image.mime).setHeader('Cache-Control', 'private, max-age=31536000, immutable');
  if (req.query.save) res.attachment(`picture-${req.params.id.slice(0, 8)}.${image.extension}`);
  res.send(image.data);
});

imagesRoutes.delete('/api/images/:id', (req, res) => {
  deleteImage(req.params.id);
  res.json({ ok: true });
});
