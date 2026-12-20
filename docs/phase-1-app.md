# EventHub — שלב 1: ארכיטקטורת האפליקציה, ה-API והמכולות

תיעוד זה מסכם את שלב 1 בפרויקט הסיום **EventHub** — מערכת הרשמה וניהול אירועים מבוססת Node.js (Express) ו-MongoDB (Mongoose).

---

## 1. ארכיטקטורה והפרדת אחריות

המערכת בנויה מ-3 שירותים מבודדים המורמים באמצעות `docker-compose.yml`:

```mermaid
flowchart LR
    User["דפדפן משתמש"] -->|"HTTP :WEB_PORT"| Web["web (Express + EJS)"]
    Web -->|"HTTP (API_URL) / רשת frontend"| API["api (Express + Mongoose)"]
    API -->|"TCP 27017 (MONGO_URI) / רשת backend"| DB[("db (MongoDB 7.0 + Volume)")]
```

### עקרונות תכנון מחייבים
1. **הפרדת אחריות קפדנית**:
   - שירות `web` אחראי אך ורק על שכבת התצוגה (SSR בעזרת EJS) ופונה בצד השרת אל `api` בלבד דרך `API_URL`. הדפדפן לעולם אינו פונה ישירות ל-`api`, ול-`web` אין שום תלות או גישה ל-MongoDB.
   - שירות `api` הוא השירות היחיד המתקשר עם `db` (דרך `MONGO_URI`) ואחראי על ולידציה, לוגיקה עסקית ושמירת הנתונים.
   - הפרדה ברמת הרשת ב-Docker Compose: `db` מחובר רק לרשת `backend`, `web` מחובר רק לרשת `frontend`, ו-`api` מגשר בין שתיהן.
2. **חשיפה מינימלית**:
   - רק שירות `web` חשוף החוצה (בפורט `${WEB_PORT}`). השירותים `api` ו-`db` נגישים פנימית בלבד.
3. **קונפיגורציה מלאה דרך `.env`**:
   - אין ערכים קשיחים (פורטים, סיסמאות או כתובות) בקוד. כל שינוי ב-`.env` מאפשר הרצה בכל סביבה.
4. **אבטחת קונטיינרים (Non-root + Multi-stage)**:
   - שני ה-Dockerfiles מבוססים על `node:22-alpine`, משתמשים ב-multi-stage build עם `npm ci --omit=dev`, ורצים כמשתמש לא-רוט (`USER node`).
5. **עמידות ו-Healthchecks**:
   - ל-`db` יש volume קבוע (`mongo-data`) ו-healthcheck (`mongosh` ping).
   - `api` תלוי ב-`db` (`condition: service_healthy`) וחושף healthcheck על `GET /health`.
   - `web` תלוי ב-`api` (`condition: service_healthy`) וחושף healthcheck על `GET /health`.
   - שני השירותים מממשים Graceful Shutdown על אותות `SIGINT` ו-`SIGTERM`.

---

## 2. מודל הנתונים (`api/src/models/Event.js`)

| שדה | סוג | חובה | תיאור |
|---|---|---|---|
| `title` | `String` | כן | כותרת האירוע |
| `date` | `Date` | כן | תאריך ושעת האירוע (מאנדקס למיון מהיר) |
| `location` | `String` | כן | מיקום האירוע |
| `description` | `String` | לא | תיאור האירוע |
| `attendees` | `Array<Attendee>` | לא | רשימת נרשמים (`name`, `email`, `registeredAt`) |

---

## 3. רשימת Endpoints

### שירות API (`api/src/app.js`)

| שיטה | נתיב | תיאור | קודי תגובה |
|---|---|---|---|
| `GET` | `/health` | בודק את סטטוס החיבור ל-MongoDB | `200` מחובר, `503` מנותק |
| `GET` | `/events` | מחזיר רשימת אירועים קרובים ממוינת לפי תאריך (`?all=true` מחזיר את כל האירועים) | `200` |
| `GET` | `/events/:id` | מחזיר פרטי אירוע בודד | `200`, `404` (לא קיים או ID לא תקין) |
| `POST` | `/events` | יצירת אירוע חדש (ולידציה ל-`title`, `date`, `location`) | `201`, `400` |
| `POST` | `/events/:id/register` | הרשמת משתתף (`name`, `email`) לאירוע קיים | `201`, `400`, `404`, `409` (אימייל כבר רשום) |
| `GET` | `/events/:id/attendees` | מחזיר את רשימת המשתתפים של אירוע | `200`, `404` |

#### דוגמאות Payload

יצירת אירוע (`POST /events`):
```json
{
  "title": "DevOps Meetup",
  "date": "2027-02-15T18:00:00.000Z",
  "location": "תל אביב",
  "description": "מפגש מקצועי בנושא Docker ו-CI/CD"
}
```

הרשמה לאירוע (`POST /events/:id/register`):
```json
{
  "name": "דנה לוי",
  "email": "dana@example.com"
}
```

### שירות Web (`web/src/app.js`)

| שיטה | נתיב | תיאור |
|---|---|---|
| `GET` | `/` | עמוד הבית — רשימת אירועים קרובים, תאריך, מיקום, כמות נרשמים וקישור להרשמה |
| `GET` | `/events/:id` | עמוד אירוע — פרטים מלאים וטופס הרשמה |
| `POST` | `/events/:id/register` | שליחת טופס ההרשמה דרך `API_URL` והצגת הודעת הצלחה/שגיאה |
| `GET` | `/admin` | עמוד מנהל — טופס יצירת אירוע, טבלת אירועים קיימים וצפייה במשתתפים (`?attendeesFor=:id`) |
| `POST` | `/admin/events` | יצירת אירוע חדש דרך `API_URL` |
| `GET` | `/health` | בדיקת תקינות שירות ה-Web (`200`) |

---

## 4. משתני סביבה (`.env`)

כל המשתנים מוגדרים בתבנית `.env.example` ומועתקים ל-`.env` (שאינו נכנס ל-Git):

| משתנה | דוגמה | בשימוש ע"י | הסבר |
|---|---|---|---|
| `MONGO_ROOT_USER` | `eventhub_admin` | `db` | שם משתמש ה-root הראשוני של MongoDB |
| `MONGO_ROOT_PASSWORD` | `change_me_strong_password` | `db` | סיסמת ה-root של MongoDB |
| `MONGO_DB` | `eventhub` | `db` | שם מסד הנתונים |
| `MONGO_URI` | `mongodb://eventhub_admin:change_me_strong_password@db:27017/eventhub?authSource=admin` | `api` | מחרוזת החיבור המלאה למסד הנתונים (יש לעדכן בהתאם לפרטי ההתחברות) |
| `API_PORT` | `3000` | `api` | הפורט הפנימי שבו מאזין שירות ה-API |
| `WEB_PORT` | `8080` | `web` | הפורט שבו מאזין ונחשף שירות ה-Web |
| `API_URL` | `http://api:3000` | `web` | כתובת שירות ה-API הפנימית שבה משתמש שירות ה-Web בצד השרת |

---

## 5. פקודות הרצה ובדיקה

### הכנת קובץ הסביבה והרמת המערכת ב-Docker Compose
```bash
cd ~/eventhub/eventhub-app
cp .env.example .env
docker compose up --build -d
```

### בדיקת סטטוס השירותים ו-Healthchecks
```bash
docker compose ps
```

לאחר שהשירותים במצב `healthy`, ניתן לפתוח בדפדפן:
- עמוד הבית: `http://localhost:8080/` (או לפי `WEB_PORT` שהוגדר ב-`.env`)
- עמוד מנהל: `http://localhost:8080/admin`
- בדיקת בריאות Web: `curl http://localhost:8080/health`

### אימות שהקונטיינרים רצים כמשתמש לא-רוט (`node`)
```bash
docker compose exec api id
docker compose exec web id
```
הפלט הצפוי בשני המקרים: `uid=1000(node) gid=1000(node) groups=1000(node)`.

### הרצת בדיקות ה-Jest בשירות ה-API
```bash
cd ~/eventhub/eventhub-app/api
npm install
npm test
```

### עצירה וניקוי
```bash
cd ~/eventhub/eventhub-app
docker compose down        # עוצר קונטיינרים ושומר את הנתונים ב-volume
docker compose down -v     # עוצר קונטיינרים ומוחק גם את ה-volume של MongoDB
```


## ניהול גרסאות (Git & GitHub)
### סביבת Git מקומית
* **גרסת Git:** `2.43.0` (על שרת Ubuntu 24.04)
* **בדיקת הגדרת משתמש מקומית:**
  ```bash
  git config --global user.name
  git config --global user.email
 ##  GitHub
 https://github.com/bardavid-y
 
 ## public repo

  https://github.com/bardavid-y/eventhub-app.git
  https://github.com/bardavid-y/eventhub-gitops.git

  # הגנה על ענף `main` (GitHub Rulesets)

## מטרה
הגנה על ענף `main` מבטיחה שכל שינוי קוד או תשתית בריפואים **`eventhub-app`** ו-**`eventhub-gitops`** יעבור דרך ענף עבודה ייעודי (branch) ו-Pull Request לפני המיזוג, וכך נשמרת היסטוריית עבודה נקייה ותהליך CI תקין[cite: 11].

## ריפואים שעליהם מוגדרת ההגנה
* `eventhub-app` (קוד האפליקציה, בדיקות, Docker, Terraform, Ansible ו-CI)[cite: 13]
* `eventhub-gitops` (מניפסטים של Kubernetes והגדרת ArgoCD)[cite: 13]

## שלבי ההגדרה ב-GitHub (באמצעות Ruleset)
הגדרת ההגנה בוצעה באמצעות **Rulesets** (המנגנון העדכני של GitHub במקום Classic branch protection rules) בכל אחד משני הריפואים:

1. היכנס לריפו ב-GitHub ועבור ל-**Settings** -> **Rules** -> **Rulesets**.
2. לחץ על **New ruleset** -> **New branch ruleset**.
3. הזן את הפרטים הבאים:
   * **Ruleset Name:** `protect-main` (שם תצוגה בלבד)
   * **Enforcement status:** `Active`
4. תחת **Target branches**:
   * לחץ על **Add target** -> **Include by pattern** (או **Include default branch**).
   * הזן את התבנית **`main`** ולחץ **Add inclusion pattern**.
5. תחת **Rules**, סמן את החוקים הבאים:
   * **Require a pull request before merging** — מחייב עבודה ב-branch ו-PR לפני מיזוג ל-`main`.
     * **Required approvals:** `0` *(בעבודה אישית, כדי לאפשר מיזוג של ה-PR לאחר בדיקה; בעבודה בצוות/זוג ניתן לשנות ל-`1`).*
   * **Block force pushes** — מונע דריסת היסטוריית ה-Git בענף `main`.
   * **Restrict deletions** — מונע מחיקה של ענף `main`.
6. לחץ על **Create** לשמירת ההגנה.

## תהליך עבודה שוטף בעקבות ההגנה
מכאן והלאה, לא מבוצע `git push` ישירות אל `main`. כל שינוי מתבצע כך:

```bash
# 1. יצירת ענף עבודה חדש מתוך main
git checkout main
git pull origin main
git checkout -b feat/<short-description>

# 2. ביצוע שינויים, commit ו-push לענף החדש
git add .
git commit -m "feat: describe the change"
git push -u origin feat/<short-description>

# 3. פתיחת Pull Request ב-GitHub ומיזוג (Merge) ל-main לאחר בדיקה
