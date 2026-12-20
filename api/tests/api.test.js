const request = require('supertest');
const mongoose = require('mongoose');
const Event = require('../src/models/Event');
const app = require('../src/app');

describe('EventHub API endpoints', () => {
  const validId = new mongoose.Types.ObjectId().toString();
  const anotherValidId = new mongoose.Types.ObjectId().toString();

  let originalReadyStateDescriptor;

  beforeAll(() => {
    originalReadyStateDescriptor = Object.getOwnPropertyDescriptor(
      mongoose.connection,
      'readyState'
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
    if (originalReadyStateDescriptor) {
      Object.defineProperty(mongoose.connection, 'readyState', originalReadyStateDescriptor);
    } else {
      delete mongoose.connection.readyState;
    }
  });

  function setDbReadyState(state) {
    Object.defineProperty(mongoose.connection, 'readyState', {
      configurable: true,
      get: () => state,
    });
  }

  describe('GET /health', () => {
    test('returns 200 when MongoDB is connected', async () => {
      setDbReadyState(1);

      const res = await request(app).get('/health');

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        status: 'ok',
        database: 'connected',
      });
    });

    test('returns 503 when MongoDB is disconnected', async () => {
      setDbReadyState(0);

      const res = await request(app).get('/health');

      expect(res.status).toBe(503);
      expect(res.body).toEqual({
        status: 'error',
        database: 'disconnected',
      });
    });
  });

  describe('GET /events', () => {
    test('returns upcoming events sorted by date ascending', async () => {
      const mockEvents = [
        {
          _id: validId,
          title: 'DevOps Meetup',
          date: '2027-01-10T18:00:00.000Z',
          location: 'Tel Aviv',
          description: 'Containers and Kubernetes',
          attendees: [],
        },
        {
          _id: anotherValidId,
          title: 'Cloud Summit',
          date: '2027-02-20T09:00:00.000Z',
          location: 'Haifa',
          description: 'Cloud architecture',
          attendees: [],
        },
      ];

      const sortMock = jest.fn().mockResolvedValue(mockEvents);
      const findSpy = jest.spyOn(Event, 'find').mockReturnValue({ sort: sortMock });

      const res = await request(app).get('/events');

      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockEvents);
      expect(findSpy).toHaveBeenCalledWith({ date: { $gte: expect.any(Date) } });
      expect(sortMock).toHaveBeenCalledWith({ date: 1 });
    });

    test('returns all events when ?all=true is provided', async () => {
      const sortMock = jest.fn().mockResolvedValue([]);
      const findSpy = jest.spyOn(Event, 'find').mockReturnValue({ sort: sortMock });

      const res = await request(app).get('/events?all=true');

      expect(res.status).toBe(200);
      expect(res.body).toEqual([]);
      expect(findSpy).toHaveBeenCalledWith({});
      expect(sortMock).toHaveBeenCalledWith({ date: 1 });
    });
  });

  describe('GET /events/:id', () => {
    test('returns a single event when found', async () => {
      const mockEvent = {
        _id: validId,
        title: 'Docker Workshop',
        date: '2027-03-15T17:00:00.000Z',
        location: 'Jerusalem',
        description: 'Hands-on lab',
        attendees: [],
      };
      jest.spyOn(Event, 'findById').mockResolvedValue(mockEvent);

      const res = await request(app).get(`/events/${validId}`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual(mockEvent);
    });

    test('returns 404 when event does not exist', async () => {
      jest.spyOn(Event, 'findById').mockResolvedValue(null);

      const res = await request(app).get(`/events/${validId}`);

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
    });

    test('returns 404 when id format is invalid', async () => {
      const findByIdSpy = jest.spyOn(Event, 'findById');

      const res = await request(app).get('/events/not-a-valid-objectid');

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
      expect(findByIdSpy).not.toHaveBeenCalled();
    });
  });

  describe('POST /events', () => {
    test('creates a new event and returns 201', async () => {
      const payload = {
        title: 'Kubernetes Night',
        date: '2027-04-05T18:30:00.000Z',
        location: 'Tel Aviv',
        description: 'Intro to K8s',
      };
      const created = {
        _id: validId,
        ...payload,
        attendees: [],
      };
      const createSpy = jest.spyOn(Event, 'create').mockResolvedValue(created);

      const res = await request(app).post('/events').send(payload);

      expect(res.status).toBe(201);
      expect(res.body).toEqual(created);
      expect(createSpy).toHaveBeenCalledWith({
        title: 'Kubernetes Night',
        date: new Date(payload.date),
        location: 'Tel Aviv',
        description: 'Intro to K8s',
      });
    });

    test('returns 400 when required fields are missing', async () => {
      const createSpy = jest.spyOn(Event, 'create');

      const res = await request(app).post('/events').send({
        title: '',
        location: '',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('title');
      expect(res.body.error).toContain('location');
      expect(res.body.error).toContain('date');
      expect(createSpy).not.toHaveBeenCalled();
    });

    test('returns 400 when date is invalid', async () => {
      const res = await request(app).post('/events').send({
        title: 'Invalid Date Event',
        date: 'not-a-date',
        location: 'Tel Aviv',
      });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('date');
    });
  });

  describe('POST /events/:id/register', () => {
    test('registers an attendee and returns 201', async () => {
      const mockEvent = {
        _id: validId,
        title: 'DevOps Day',
        attendees: [],
        save: jest.fn().mockResolvedValue(true),
      };
      jest.spyOn(Event, 'findById').mockResolvedValue(mockEvent);

      const res = await request(app)
        .post(`/events/${validId}/register`)
        .send({ name: 'Dana Levi', email: 'Dana@Example.com' });

      expect(res.status).toBe(201);
      expect(res.body.attendeesCount).toBe(1);
      expect(res.body.attendee.name).toBe('Dana Levi');
      expect(res.body.attendee.email).toBe('dana@example.com');
      expect(mockEvent.save).toHaveBeenCalledTimes(1);
    });

    test('returns 400 when name or email is missing or invalid', async () => {
      const res = await request(app)
        .post(`/events/${validId}/register`)
        .send({ name: '', email: 'invalid-email' });

      expect(res.status).toBe(400);
      expect(res.body.error).toContain('name');
      expect(res.body.error).toContain('email');
    });

    test('returns 409 when email is already registered', async () => {
      const mockEvent = {
        _id: validId,
        title: 'DevOps Day',
        attendees: [{ name: 'Dana Levi', email: 'dana@example.com', registeredAt: new Date() }],
        save: jest.fn(),
      };
      jest.spyOn(Event, 'findById').mockResolvedValue(mockEvent);

      const res = await request(app)
        .post(`/events/${validId}/register`)
        .send({ name: 'Dana Levi', email: 'dana@example.com' });

      expect(res.status).toBe(409);
      expect(res.body).toHaveProperty('error');
      expect(mockEvent.save).not.toHaveBeenCalled();
    });

    test('returns 404 when event does not exist', async () => {
      jest.spyOn(Event, 'findById').mockResolvedValue(null);

      const res = await request(app)
        .post(`/events/${validId}/register`)
        .send({ name: 'Dana Levi', email: 'dana@example.com' });

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
    });

    test('returns 404 when id format is invalid', async () => {
      const res = await request(app)
        .post('/events/invalid-id/register')
        .send({ name: 'Dana Levi', email: 'dana@example.com' });

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
    });
  });

  describe('GET /events/:id/attendees', () => {
    test('returns attendees list for an existing event', async () => {
      const registeredAt = '2027-01-01T12:00:00.000Z';
      const mockEvent = {
        _id: validId,
        title: 'CI/CD Seminar',
        attendees: [
          { name: 'Noam Cohen', email: 'noam@example.com', registeredAt },
        ],
      };
      jest.spyOn(Event, 'findById').mockResolvedValue(mockEvent);

      const res = await request(app).get(`/events/${validId}/attendees`);

      expect(res.status).toBe(200);
      expect(res.body).toEqual({
        eventId: validId,
        title: 'CI/CD Seminar',
        count: 1,
        attendees: mockEvent.attendees,
      });
    });

    test('returns 404 when event is not found', async () => {
      jest.spyOn(Event, 'findById').mockResolvedValue(null);

      const res = await request(app).get(`/events/${validId}/attendees`);

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
    });

    test('returns 404 when id format is invalid', async () => {
      const res = await request(app).get('/events/bad-id/attendees');

      expect(res.status).toBe(404);
      expect(res.body).toHaveProperty('error');
    });
  });
});
