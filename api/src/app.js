const express = require('express');
const cors = require('cors');
const mongoose = require('mongoose');
const Event = require('./models/Event');

const app = express();

app.use(cors());
app.use(express.json());

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function isValidObjectId(id) {
  return mongoose.Types.ObjectId.isValid(id);
}

// GET /health - verify MongoDB connection
app.get('/health', (req, res) => {
  const isConnected = mongoose.connection.readyState === 1;
  if (!isConnected) {
    return res.status(503).json({
      status: 'error',
      database: 'disconnected',
    });
  }
  return res.status(200).json({
    status: 'ok',
    database: 'connected',
  });
});

// GET /events - return upcoming events sorted by date ascending (or all when ?all=true)
app.get('/events', async (req, res, next) => {
  try {
    let filter = {};
    if (req.query.all !== 'true') {
      const startOfToday = new Date();
      startOfToday.setUTCHours(0, 0, 0, 0);
      filter = { date: { $gte: startOfToday } };
    }

    const events = await Event.find(filter).sort({ date: 1 });
    return res.status(200).json(events);
  } catch (err) {
    return next(err);
  }
});

// GET /events/:id - return a single event (404 if not found or invalid id)
app.get('/events/:id', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    return res.status(200).json(event);
  } catch (err) {
    return next(err);
  }
});

// POST /events - create a new event
app.post('/events', async (req, res, next) => {
  try {
    const { title, date, location, description } = req.body || {};

    const errors = [];
    if (typeof title !== 'string' || !title.trim()) {
      errors.push('title is required');
    }
    if (typeof location !== 'string' || !location.trim()) {
      errors.push('location is required');
    }

    const parsedDate = date ? new Date(date) : null;
    if (!parsedDate || Number.isNaN(parsedDate.getTime())) {
      errors.push('date must be a valid date');
    }

    if (errors.length > 0) {
      return res.status(400).json({ error: errors.join(', ') });
    }

    const event = await Event.create({
      title: title.trim(),
      date: parsedDate,
      location: location.trim(),
      description: typeof description === 'string' ? description.trim() : '',
    });

    return res.status(201).json(event);
  } catch (err) {
    return next(err);
  }
});

// POST /events/:id/register - register an attendee to an existing event
app.post('/events/:id/register', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const { name, email } = req.body || {};
    const errors = [];
    if (typeof name !== 'string' || !name.trim()) {
      errors.push('name is required');
    }
    if (typeof email !== 'string' || !EMAIL_REGEX.test(email.trim())) {
      errors.push('a valid email is required');
    }

    if (errors.length > 0) {
      return res.status(400).json({ error: errors.join(', ') });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const normalizedEmail = email.trim().toLowerCase();
    const alreadyRegistered = event.attendees.some(
      (attendee) => attendee.email.toLowerCase() === normalizedEmail
    );
    if (alreadyRegistered) {
      return res.status(409).json({ error: 'This email is already registered for the event' });
    }

    const attendee = {
      name: name.trim(),
      email: normalizedEmail,
      registeredAt: new Date(),
    };

    event.attendees.push(attendee);
    await event.save();

    const savedAttendee = event.attendees[event.attendees.length - 1];
    return res.status(201).json({
      message: 'Registration successful',
      attendee: savedAttendee,
      attendeesCount: event.attendees.length,
    });
  } catch (err) {
    return next(err);
  }
});

// GET /events/:id/attendees - return attendee list for an event
app.get('/events/:id/attendees', async (req, res, next) => {
  try {
    const { id } = req.params;
    if (!isValidObjectId(id)) {
      return res.status(404).json({ error: 'Event not found' });
    }

    const event = await Event.findById(id);
    if (!event) {
      return res.status(404).json({ error: 'Event not found' });
    }

    return res.status(200).json({
      eventId: event._id,
      title: event.title,
      count: event.attendees.length,
      attendees: event.attendees,
    });
  } catch (err) {
    return next(err);
  }
});

// 404 fallback for unknown routes
app.use((req, res) => {
  res.status(404).json({ error: 'Route not found' });
});

// Central error handler
app.use((err, req, res, _next) => {
  if (err && err.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON payload' });
  }
  console.error('Unhandled API error:', err);
  return res.status(500).json({ error: 'Internal server error' });
});

module.exports = app;
