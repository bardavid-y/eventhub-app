const path = require('path');
const express = require('express');

function formatDateHe(dateValue) {
  const date = new Date(dateValue);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return new Intl.DateTimeFormat('he-IL', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(date);
}

function translateApiError(status, apiMessage) {
  if (status === 409) {
    return 'כתובת האימייל הזו כבר רשומה לאירוע זה.';
  }
  if (status === 404) {
    return 'האירוע המבוקש לא נמצא.';
  }
  if (status === 400) {
    if (apiMessage && apiMessage.includes('email')) {
      return 'נא להזין שם מלא וכתובת אימייל תקינה.';
    }
    if (apiMessage && (apiMessage.includes('title') || apiMessage.includes('date') || apiMessage.includes('location'))) {
      return 'נא למלא כותרת, תאריך תקין ומיקום לאירוע.';
    }
    return 'הנתונים שהוזנו אינם תקינים. נא לבדוק ולנסות שוב.';
  }
  return 'אירעה שגיאה בתקשורת עם השרת. נא לנסות שוב מאוחר יותר.';
}

function createApp(apiUrl) {
  const normalizedApiUrl = apiUrl.replace(/\/+$/, '');
  const app = express();

  app.set('view engine', 'ejs');
  app.set('views', path.join(__dirname, 'views'));

  app.use(express.urlencoded({ extended: false }));
  app.use(express.json());
  app.use(express.static(path.join(__dirname, 'public')));

  app.use((req, res, next) => {
    res.locals.currentPath = req.path;
    res.locals.formatDateHe = formatDateHe;
    next();
  });

  async function apiRequest(endpoint, options = {}) {
    const response = await fetch(`${normalizedApiUrl}${endpoint}`, {
      ...options,
      headers: {
        'Content-Type': 'application/json',
        ...(options.headers || {}),
      },
    });

    const contentType = response.headers.get('content-type') || '';
    const data = contentType.includes('application/json')
      ? await response.json()
      : null;

    return { ok: response.ok, status: response.status, data };
  }

  // GET /health
  app.get('/health', (req, res) => {
    return res.status(200).json({ status: 'ok' });
  });

  // GET / - Home page with upcoming events
  app.get('/', async (req, res) => {
    try {
      const result = await apiRequest('/events');
      if (!result.ok) {
        return res.status(502).render('index', {
          pageTitle: 'אירועים קרובים',
          events: [],
          errorMessage: 'לא ניתן לטעון כרגע את רשימת האירועים מהשרת.',
        });
      }

      return res.render('index', {
        pageTitle: 'אירועים קרובים',
        events: Array.isArray(result.data) ? result.data : [],
        errorMessage: null,
      });
    } catch (err) {
      console.error('Error fetching events from API:', err.message);
      return res.status(502).render('index', {
        pageTitle: 'אירועים קרובים',
        events: [],
        errorMessage: 'שירות ה-API אינו זמין כרגע. נא לנסות שוב בעוד רגע.',
      });
    }
  });

  // GET /events/:id - Event details and registration form
  app.get('/events/:id', async (req, res) => {
    try {
      const result = await apiRequest(`/events/${encodeURIComponent(req.params.id)}`);
      if (result.status === 404) {
        return res.status(404).render('not-found', {
          pageTitle: 'האירוע לא נמצא',
          message: 'האירוע שחיפשת אינו קיים או שהקישור אינו תקין.',
        });
      }
      if (!result.ok) {
        return res.status(502).render('not-found', {
          pageTitle: 'שגיאה בטעינת האירוע',
          message: 'אירעה שגיאה בטעינת פרטי האירוע. נא לנסות שוב.',
        });
      }

      return res.render('event', {
        pageTitle: result.data.title,
        event: result.data,
        feedback: null,
        formData: { name: '', email: '' },
      });
    } catch (err) {
      console.error('Error fetching event details:', err.message);
      return res.status(502).render('not-found', {
        pageTitle: 'שגיאת תקשורת',
        message: 'לא ניתן להתחבר לשירות ה-API כרגע.',
      });
    }
  });

  // POST /events/:id/register - Submit attendee registration via API_URL
  app.post('/events/:id/register', async (req, res) => {
    const eventId = req.params.id;
    const name = (req.body.name || '').trim();
    const email = (req.body.email || '').trim();

    try {
      const registerResult = await apiRequest(`/events/${encodeURIComponent(eventId)}/register`, {
        method: 'POST',
        body: JSON.stringify({ name, email }),
      });

      const eventResult = await apiRequest(`/events/${encodeURIComponent(eventId)}`);
      if (eventResult.status === 404) {
        return res.status(404).render('not-found', {
          pageTitle: 'האירוע לא נמצא',
          message: 'האירוע שאליו ניסית להירשם אינו קיים.',
        });
      }

      const feedback = registerResult.ok
        ? { type: 'success', text: `ההרשמה הושלמה בהצלחה! נתראה באירוע, ${name}.` }
        : {
            type: 'error',
            text: translateApiError(registerResult.status, registerResult.data && registerResult.data.error),
          };

      return res.status(registerResult.ok ? 200 : registerResult.status).render('event', {
        pageTitle: eventResult.data ? eventResult.data.title : 'פרטי אירוע',
        event: eventResult.data,
        feedback,
        formData: registerResult.ok ? { name: '', email: '' } : { name, email },
      });
    } catch (err) {
      console.error('Error registering attendee:', err.message);
      return res.status(502).render('not-found', {
        pageTitle: 'שגיאת תקשורת',
        message: 'לא ניתן להשלים את ההרשמה כרגע עקב שגיאת תקשורת עם השרת.',
      });
    }
  });

  async function renderAdminPage(res, options = {}) {
    const {
      feedback = null,
      formData = { title: '', date: '', location: '', description: '' },
      attendeesFor = null,
      statusCode = 200,
    } = options;

    try {
      const eventsResult = await apiRequest('/events?all=true');
      const events = eventsResult.ok && Array.isArray(eventsResult.data) ? eventsResult.data : [];

      let selectedAttendees = null;
      let attendeesError = null;

      if (attendeesFor) {
        const attendeesResult = await apiRequest(
          `/events/${encodeURIComponent(attendeesFor)}/attendees`
        );
        if (attendeesResult.ok) {
          selectedAttendees = attendeesResult.data;
        } else {
          attendeesError = translateApiError(
            attendeesResult.status,
            attendeesResult.data && attendeesResult.data.error
          );
        }
      }

      const loadError = !eventsResult.ok ? 'לא ניתן לטעון את רשימת האירועים מהשרת.' : null;

      return res.status(statusCode).render('admin', {
        pageTitle: 'ניהול אירועים',
        events,
        feedback,
        formData,
        selectedAttendees,
        attendeesError,
        loadError,
      });
    } catch (err) {
      console.error('Error rendering admin page:', err.message);
      return res.status(502).render('admin', {
        pageTitle: 'ניהול אירועים',
        events: [],
        feedback,
        formData,
        selectedAttendees: null,
        attendeesError: null,
        loadError: 'שירות ה-API אינו זמין כרגע. נא לנסות שוב בעוד רגע.',
      });
    }
  }

  // GET /admin - Admin dashboard: create event + list events + view attendees
  app.get('/admin', async (req, res) => {
    const createdFlag = req.query.created === '1';
    const attendeesFor = typeof req.query.attendeesFor === 'string' ? req.query.attendeesFor : null;

    return renderAdminPage(res, {
      feedback: createdFlag ? { type: 'success', text: 'האירוע נוצר בהצלחה!' } : null,
      attendeesFor,
    });
  });

  // POST /admin/events - Create new event via API_URL
  app.post('/admin/events', async (req, res) => {
    const formData = {
      title: (req.body.title || '').trim(),
      date: (req.body.date || '').trim(),
      location: (req.body.location || '').trim(),
      description: (req.body.description || '').trim(),
    };

    try {
      const createResult = await apiRequest('/events', {
        method: 'POST',
        body: JSON.stringify(formData),
      });

      if (createResult.ok) {
        return res.redirect('/admin?created=1');
      }

      return renderAdminPage(res, {
        statusCode: createResult.status,
        feedback: {
          type: 'error',
          text: translateApiError(createResult.status, createResult.data && createResult.data.error),
        },
        formData,
      });
    } catch (err) {
      console.error('Error creating event:', err.message);
      return renderAdminPage(res, {
        statusCode: 502,
        feedback: {
          type: 'error',
          text: 'שירות ה-API אינו זמין כרגע. לא ניתן ליצור אירוע חדש.',
        },
        formData,
      });
    }
  });

  // 404 fallback
  app.use((req, res) => {
    return res.status(404).render('not-found', {
      pageTitle: 'העמוד לא נמצא',
      message: 'העמוד שחיפשת אינו קיים.',
    });
  });

  return app;
}

module.exports = createApp;
