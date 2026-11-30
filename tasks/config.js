// חיבור ל-Supabase (פרויקט pelo-tasks). המפתח הזה ציבורי מטבעו; ההגנה היא בכניסה עם קוד וב-RLS.
// כל שותף נכנס עם המשתמש שלו (USERS). הקוד שמקלידים לא נשמר כאן.
window.PELO_CONFIG = {
  SUPABASE_URL: "https://fmodnzredtycnaymlzym.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImZtb2RuenJlZHR5Y25heW1senltIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTYwMjg3ODgsImV4cCI6MjExMTYwNDc4OH0.6duPjH31P3gyxN0GNXs9U_g5v2DUN3Zi4rwoV07QiDw",
  VAPID_PUBLIC: "BEzgHgZeV9MWK0H-r7jNV06x_4x3TZK0x1iCbBVuN9vgclXDA8aFHEBEkJF1yV6xyXxzGcrtwiK5cMiMYop56xw",
  USERS: [
    { name: "שחר", email: "shahar@pelo-tasks.app", photo: "img/shahar.jpg" },
    { name: "ישי", email: "yishai@pelo-tasks.app", photo: "img/yishai.jpg" },
    { name: "גל",  email: "gal@pelo-tasks.app", photo: "img/gal.jpg" }
  ]
};
