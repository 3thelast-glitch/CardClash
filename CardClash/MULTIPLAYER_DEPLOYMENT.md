# تشغيل خادم Card Clash Multiplayer

يعمل خادم اللعب الجماعي عبر HTTP وWebSocket على المسار `/multiplayer`. يحتاج العميل إلى متغير البيئة `EXPO_PUBLIC_MP_SERVER_URL`، مثل:

```bash
EXPO_PUBLIC_MP_SERVER_URL=wss://your-service.example.com/multiplayer
```

في GitHub افتح **Settings → Secrets and variables → Actions → Variables** وأنشئ متغير Repository باسم `EXPO_PUBLIC_MP_SERVER_URL`. يمرره Workflow إصدار Android إلى Expo أثناء بناء Player وDeveloper. إذا غاب المتغير يبقى APK قادرًا على الإقلاع، لكن شاشة اللعب الأونلاين تعرض خطأ إعداد عند محاولة الاتصال.

## التشغيل المحلي

```bash
pnpm install
MULTIPLAYER_PORT=3001 pnpm server:multiplayer
```

يمكن فحص الصحة عبر `http://localhost:3001/health`، بينما يتصل العميل عبر `ws://localhost:3001/multiplayer`.

## النشر على Render

طريقة النشر الوحيدة المعتمدة للخادم هي ملف `render.yaml` في جذر المستودع (خدمة `card-clash-rooms`). يبني Render الخادم بالأمر `pnpm build:multiplayer` (حزمة esbuild إلى `dist/multiplayer-server.js`) ويشغّله بالأمر `pnpm start:multiplayer` (‏`node` على الناتج المُجمَّع بوضع الإنتاج)، مع فحص صحة على `/health`. أمر `pnpm server:multiplayer` (‏`tsx watch`) مخصص للتطوير المحلي فقط ولا يُستخدم في الإنتاج. بعد إنشاء الخدمة عيّن `EXPO_PUBLIC_MP_SERVER_URL` في بيئة تطبيق Expo إلى عنوان HTTPS/WSS للخدمة. لا تُضمّن أسراراً داخل التطبيق المحمول.

الخادم الحالي يحفظ الغرف والنتائج في ذاكرة العملية. لذلك يجب تشغيله كنسخة واحدة؛ تشغيل عدة نسخ خلف موازن تحميل دون مخزن حالة مشترك قد يوزع لاعبي الغرفة الواحدة على عمليات مختلفة. إذا كان النشر على Manus WebDev، فالنمط المحجوز Reserved Hosting أنسب من Autoscale لهذه الحالة ذات الحالة داخل الذاكرة.

## بروتوكول الأدوار

تبدأ الجولة بالمضيف، وتُرسل قيمة `turnPlayerId` مع `BATTLE_START`. بعد كشف اللاعب الأول تُرسل `TURN_CHANGED` وينتقل الدور للاعب الآخر. بعد اكتمال النتيجة يتناوب اللاعب الذي يبدأ الجولة التالية. الخادم يرفض أي `REVEAL_CARD` خارج الدور أو خارج رقم الجولة الحالي.

## تحقق إصدار Android

يبني Workflow الإصدار نسختَي APK، ويتحقق من التوقيع والبيانات الوصفية، ثم يثبت كل نسخة ويفتحها داخل Android Emulator. يتوقف النشر إذا خرجت عملية التطبيق في أول 15 ثانية أو ظهر Crash/ANR في السجل.

## ملاحظات الإنتاج

يفرض الخادم حدًا 16 KiB للرسالة، ومخطط payload صارمًا، وحدًا لمعدل الرسائل، ويربط أوامر الغرفة بالـsocket وتوكن إعادة اتصال سري. يجب أيضًا إضافة مخزن حالة مشترك، مثل Redis، قبل تشغيل عدة نسخ، واستخدام TLS. ربط جلسة WebSocket بحساب/JWT يبقى مطلوبًا إذا أصبحت الخدمة عامة ومرتبطة بجوائز أو بيانات حسابات.
