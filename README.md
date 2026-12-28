# TEJAM

Oziq-ovqat isrofini kamaytiruvchi va hamyonbop xarid imkonini beruvchi platforma.
Bo'z tumani, Andijon viloyati uchun. Responsive web ilova + PWA. Interfeys: O'zbekcha va ruscha.

Stack: vanilla HTML/CSS/JS (ES modules, build yo'q), Supabase (Auth, PostgreSQL, Storage, RLS, RPC),
OpenStreetMap koordinatalari, Render Static Site.

## Tuzilma

```
index.html              yagona sahifa (hash routing)
manifest.json, sw.js    PWA
css/style.css           dizayn tizimi (ranglar tokenlari, light/dark)
css/responsive.css      telefon birinchi, planshet/desktop qatlami
js/config.js            public Supabase URL va anon kalit
js/supabase.js          Supabase klienti
js/app.js               router, header, tab bar, hisob sahifasi, boot
js/auth.js              login/ro'yxatdan o'tish (rol tanlash: xaridor yoki sotuvchi)
js/products.js          bosh sahifa, katalog, TEJAM bo'limi, mahsulot, sevimlilar
js/orders.js            savatcha, checkout, buyurtmalar, sharh
js/seller.js            sotuvchi kabineti: do'kon, mahsulotlar, buyurtmalar, statistika
js/admin.js             admin panel: statistika, do'konlar, foydalanuvchilar, sozlamalar
js/i18n.js, utils.js    tarjima, yordamchilar, SVG ikonkalar
locales/uz.json, ru.json tarjimalar (290 kalit, ikkala tilda bir xil)
supabase/README.md      ma'lumotlar bazasi migratsiyalari va xavfsizlik modeli
.env.example            muhit o'zgaruvchilari namunasi
```

## Ishga tushirish (lokal)

Service worker va ES modullari uchun oddiy statik server kerak:

```bash
cd tejam
python3 -m http.server 8080
```

So'ng `http://localhost:8080` ni oching.

## Supabase

Loyiha allaqachon sozlangan (migratsiyalar `supabase/README.md` da). Yangi loyiha uchun
migratsiyalarni shu tartibda qo'llang, keyin birinchi adminni yarating (quyida).

Frontendda faqat public anon kalit bor. `service_role` kalitni hech qachon frontendga qo'ymang.

### Birinchi admin

Admin rolini UI orqali berib bo'lmaydi. Ro'yxatdan o'tgan hisobingiz uchun SQL editorda bir marta:

```sql
update public.tj_profiles
set role = 'admin'
where id = (select id from auth.users where email = 'you@example.com');
```

## Deploy (GitHub + Render)

1. GitHub'da yangi repo yarating va kodni yuklang:
   ```bash
   git init
   git add .
   git commit -m "TEJAM MVP"
   git branch -M main
   git remote add origin https://github.com/<user>/tejam.git
   git push -u origin main
   ```
2. Render'da **New > Static Site** ni tanlang, reponi ulang.
3. Sozlamalar:
   - Build Command: bo'sh qoldiring
   - Publish Directory: `.`
4. Deploy tugagach, Supabase **Authentication > URL Configuration** bo'limida Site URL va
   Redirect URL ga Render manzilini qo'shing. Aks holda elektron pochta tasdiqlash havolalari ishlamaydi.

## Xavfsizlik (qisqacha)

- Narx va summalarni server hisoblaydi (`tj_create_order`). Klient faqat mahsulot ID va miqdor yuboradi.
- Qoldiq atomik kamaytiriladi (`FOR UPDATE`), bitta buyurtma xatosi butun tranzaksiyani bekor qiladi.
- Buyurtma jadvaliga to'g'ridan-to'g'ri yozib bo'lmaydi, faqat RPC orqali.
- Rol, do'kon tasdig'i va bloklash foydalanuvchi tomonidan o'zgartirilmaydi (triggerlar `auth.uid()` va `tj_is_admin()` bo'yicha tekshiradi).
- Muddati o'tgan mahsulotlar RLS va buyurtma funksiyasi tomonidan rad etiladi.
- To'lov faqat naqd. Soxta to'lov tasdig'i yo'q.

## Ma'lum cheklovlar

- Kirish elektron pochta va parol orqali. Telefon raqam bo'yicha SMS kirish uchun SMS provayder kerak.
- Kuryer roli yo'q: yetkazib berishni sotuvchining o'zi amalga oshiradi.
- Xarita: koordinatalar qo'lda kiritiladi, OpenStreetMap havolasi bor. Interaktiv tanlash keyingi bosqich.
- Rasm yuklash faqat hajm (3 MB) va tur bo'yicha tekshiriladi, siqish yo'q.
- Komissiya foizi saqlanadi, lekin buyurtma summasiga hali qo'llanmaydi.
- Demo ma'lumot yo'q, shuning uchun bo'sh holatlar real ko'rinadi.
