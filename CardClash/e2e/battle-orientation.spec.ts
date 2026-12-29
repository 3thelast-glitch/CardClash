import { expect, test, type Locator, type Page } from '@playwright/test';

type Bounds = { x: number; y: number; width: number; height: number };

async function assertNoHorizontalOverflow(page: Page) {
  const metrics = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    viewportWidth: window.innerWidth,
  }));

  expect(metrics.scrollWidth, 'يجب ألا يظهر تمرير أفقي غير مقصود').toBeLessThanOrEqual(
    metrics.viewportWidth + 1,
  );
}

async function expectInsideViewport(page: Page, locator: Locator): Promise<Bounds> {
  const bounds = await locator.boundingBox();
  expect(bounds, 'العنصر المطلوب يجب أن يكون مرئياً').not.toBeNull();

  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();
  const box = bounds as Bounds;

  expect(box.x).toBeGreaterThanOrEqual(-1);
  expect(box.y).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);
  expect(box.y + box.height).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  return box;
}

/**
 * لعنصر طويل داخل صفحة قابلة للتمرير عمودياً: لا يمكن اشتراط ظهور العنصر كاملاً
 * دفعة واحدة داخل النافذة (ساحة التدريب 828px ولوحة السكتشات 812px في الوضع
 * العمودي، ومنطقة التمرير المرئية أقصر من النافذة بسبب الشريط العلوي الثابت).
 * القصد الحقيقي للفحص «بلا قص» هو:
 * (1) لا يوجد سلف يقصّ المحتوى (overflow:hidden مع محتوى أطول)،
 * (2) أعلى العنصر يصل داخل النافذة عند التمرير إليه بلا قص أفقي،
 * (3) أسفل العنصر يصل كاملاً داخل النافذة عند التمرير إلى نهايته.
 */
async function expectReachableInScrollFlow(page: Page, locator: Locator) {
  const viewport = page.viewportSize();
  expect(viewport).not.toBeNull();

  const clippers = await locator.evaluate((el) => {
    const found: string[] = [];
    let node: HTMLElement | null = el as HTMLElement;
    while (node && node !== document.body) {
      const cs = getComputedStyle(node);
      if (
        (cs.overflowY === 'hidden' || cs.overflow === 'hidden') &&
        node.scrollHeight > node.clientHeight
      ) {
        found.push(`${node.tagName}.${node.className}`);
      }
      node = node.parentElement;
    }
    return found;
  });
  expect(clippers, 'يجب ألا يقص أي عنصر أب محتوى العنصر').toEqual([]);

  await locator.scrollIntoViewIfNeeded();
  const topBox = await locator.boundingBox();
  expect(topBox, 'العنصر المطلوب يجب أن يكون موجوداً').not.toBeNull();
  const top = topBox as Bounds;
  expect(top.y).toBeGreaterThanOrEqual(-1);
  expect(top.y).toBeLessThan(viewport?.height ?? 0);
  expect(top.x).toBeGreaterThanOrEqual(-1);
  expect(top.x + top.width).toBeLessThanOrEqual((viewport?.width ?? 0) + 1);

  await locator.evaluate((el) => el.scrollIntoView({ block: 'end' }));
  await page.waitForTimeout(300);
  const bottomBox = await locator.boundingBox();
  expect(bottomBox, 'العنصر المطلوب يجب أن يكون موجوداً').not.toBeNull();
  const bottom = bottomBox as Bounds;
  expect(bottom.y + bottom.height).toBeLessThanOrEqual((viewport?.height ?? 0) + 1);
  expect(bottom.y + bottom.height).toBeGreaterThan(0);
}

async function openSinglePlayerBattle(page: Page) {
  // التدفق الحالي للواجهة: شاشة البداية (زر «العب الآن») ← أنماط اللعب (ضد الذكاء
  // الاصطناعي) ← الصعوبة ← إعداد الجولات ← ترتيب البطاقات ← ساحة المعركة.
  await page.goto('/screens/splash');
  await expect(page.getByText('ابدأ المواجهة')).toBeVisible();
  await page.getByTestId('primary-play-action').click();

  await expect(page.getByText('ضد الذكاء الاصطناعي', { exact: true })).toBeVisible();
  await page.getByText('ضد الذكاء الاصطناعي', { exact: true }).click();

  await expect(page.getByText('متوسط', { exact: true })).toBeVisible();
  await page.getByText('متوسط', { exact: true }).click();
  await page.getByText('متابعة — متوسط', { exact: true }).click();

  await expect(page.getByText('متابعة إلى اختيار البطاقات', { exact: true })).toBeVisible();
  await page.getByText('متابعة إلى اختيار البطاقات', { exact: true }).click();

  // خطوة الأرقام المحظوظة (شاشة leaderboard) تسبق اختيار البطاقات في التدفق الحالي.
  await expect(page.getByText('🎲 أرقامك المحظوظة')).toBeVisible();
  await page.getByText('🎲 عشوائي', { exact: true }).click();
  await page.getByText('التالي →', { exact: true }).click();

  await expect(page.getByText('رتّب بطاقاتك')).toBeVisible();
  await page.getByText(/🔀/).first().click();
  await page.getByText('ابدأ المعركة ⚔️', { exact: true }).click();
  await expect(page.getByTestId('battle-arena')).toBeVisible();
}

test('ساحة المعركة تنتقل من عمودي إلى أفقي بلا قص للعناصر', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openSinglePlayerBattle(page);

  await page.waitForTimeout(350);
  await assertNoHorizontalOverflow(page);

  const portraitPlayer = await expectInsideViewport(page, page.getByTestId('battle-player-panel'));
  const portraitCommand = await expectInsideViewport(page, page.getByTestId('battle-command-panel'));
  const portraitBot = await expectInsideViewport(page, page.getByTestId('battle-bot-panel'));
  // الترتيب العمودي المقصود في التصميم الحالي (موثّق في battle.tsx): البوت أعلى
  // الشاشة، ثم الأوامر، ثم اللاعب أسفلها — عبر flexDirection: column-reverse.
  expect(portraitBot.y).toBeLessThan(portraitCommand.y);
  expect(portraitCommand.y).toBeLessThan(portraitPlayer.y);

  await page.setViewportSize({ width: 1024, height: 768 });
  await page.waitForTimeout(350);
  await assertNoHorizontalOverflow(page);

  const landscapePlayer = await expectInsideViewport(page, page.getByTestId('battle-player-panel'));
  const landscapeCommand = await expectInsideViewport(page, page.getByTestId('battle-command-panel'));
  const landscapeBot = await expectInsideViewport(page, page.getByTestId('battle-bot-panel'));
  expect(landscapePlayer.x).toBeLessThan(landscapeCommand.x);
  expect(landscapeCommand.x).toBeLessThan(landscapeBot.x);
});

test('الشاشة الرئيسية والإعدادات لا تكتسبان تمريراً أفقياً بعد التدوير', async ({ page }) => {
  for (const viewport of [
    { width: 390, height: 844 },
    { width: 1024, height: 768 },
  ]) {
    await page.setViewportSize(viewport);
    await page.goto('/screens/splash');
    await expect(page.getByText('CARD CLASH', { exact: true })).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await page.goto('/screens/settings');
    await expect(page.getByText('الإعدادات')).toBeVisible();
    await assertNoHorizontalOverflow(page);
  }
});


test('صفحة التعليمات تعمل في الوضعين وتعرض الأدلة بلا قص', async ({ page }) => {
  const viewports = [
    { width: 390, height: 844, name: 'عمودي' },
    { width: 1024, height: 768, name: 'أفقي' },
  ];

  for (const viewport of viewports) {
    await page.setViewportSize(viewport);
    // تحميل التطبيق أولاً يجعل مترجم Expo يجهز حزمة المسار قبل فتح صفحة الدليل مباشرةً.
    await page.goto('/screens/splash');
    await expect(page.getByTestId('how-to-play-link')).toBeVisible();
    await page.goto('/screens/how-to-play');

    await expect(page.getByTestId('how-to-play-screen')).toBeVisible();
    await expect(page.getByText('افهم المواجهة. خطّط بذكاء. وانتصر.')).toBeVisible();
    await assertNoHorizontalOverflow(page);

    await expect(page.getByTestId('training-arena')).toBeAttached();
    // تعيد بطاقات التدريب الرسم بعد تحميل بيانات البطاقات من التخزين؛ ننتظر الاستقرار ثم نلتقط العنصر من جديد.
    await page.waitForTimeout(350);
    const trainingArena = page.getByTestId('training-arena');
    // ساحة التدريب عنصر طويل داخل صفحة تمرير: نتحقق من وصوله كاملاً بلا قص
    // (أعلاه وأسفله) بدل اشتراط ظهوره دفعة واحدة داخل النافذة.
    await expectReachableInScrollFlow(page, trainingArena);
    await expect(page.getByTestId('training-run-button')).toBeVisible();
    await page.getByTestId('training-run-button').click();
    await expect(page.getByText(/تفوقت بطاقة اللاعب|تفوقت بطاقة الخصم|تعادل الضرر/)).toBeVisible();
    await assertNoHorizontalOverflow(page);

    const visualDemo = page.getByTestId('guide-mechanics-demo');
    await visualDemo.scrollIntoViewIfNeeded();
    await expectInsideViewport(page, visualDemo);
    await page.getByTestId('replay-guide-animation').click();

    const sketches = page.getByTestId('guide-sketch-board');
    // لوحة السكتشات طويلة أيضاً في الوضع العمودي (812px): نفس فحص الوصول بلا قص.
    await expectReachableInScrollFlow(page, sketches);
    await expect(page.getByText('سكتش الجولة')).toBeVisible();
    await expect(page.getByText('سكتش الفصائل')).toBeVisible();
    await expect(page.getByText('سكتش القدرات')).toBeVisible();
    await assertNoHorizontalOverflow(page);
  }
});
