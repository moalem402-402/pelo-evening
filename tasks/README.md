# PELO משימות

לוח משימות פשוט לשותפי PELO BUSINESS: קבוצה לכל שותף (ישי, שחר, גל), משימה, סטטוס ותאריך. נפתח בטלפון ומותקן למסך הבית כמו אפליקציה.

## איך זה עובד
- בלי הגדרות Supabase ב-`config.js` האפליקציה רצה במצב הדגמה ושומרת רק בדפדפן.
- עם הגדרות: כל השותפים רואים את אותן משימות, ועדכון בטלפון אחד מופיע מיד אצל כולם.
- כניסה: קוד צוות אחד שמקלידים פעם אחת, ואז בוחרים "מי אתה". הטלפון זוכר את שניהם.

## הקמה (פעם אחת)
1. ב-Supabase פותחים פרויקט חדש (חינמי).
2. SQL Editor: מריצים את `schema.sql`.
3. Authentication > Users > Add user: מייל צוות (למשל team@pelo…) וסיסמה = `pelo-team:` ואחריו קוד הצוות באותיות קטנות (כך גם קוד קצר עובר את מינימום 6 התווים של Supabase). לסמן Auto Confirm.
4. Authentication > Providers > Email: לכבות "Allow new users to sign up", כדי שאף אחד אחר לא יוכל להירשם.
5. Project Settings > API: מעתיקים את Project URL ואת ה-anon key ל-`config.js`, ואת מייל הצוות ל-`TEAM_EMAIL`.

## התקנה בטלפון
- אייפון: פותחים ב-Safari, שיתוף > "הוסף למסך הבית".
- אנדרואיד: פותחים ב-Chrome, תפריט > "התקן אפליקציה".

כתובת: Cloudflare Pages (pelo-tasks.pages.dev), מקושר לענף הזה, Build output directory = tasks. Netlify הושהה בגלל קרדיטים.
