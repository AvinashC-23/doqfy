import { test, expect, Page } from '@playwright/test';

const password = process.env['DOQFY_DEMO_PASSWORD'];
if (!password) throw new Error('Set DOQFY_DEMO_PASSWORD to the seeded demo password.');
async function login(page: Page, username = 'manager') {
  await page.goto('/login');
  await page.getByLabel('Username', { exact: true }).fill(username);
  await page.getByLabel('Password', { exact: true }).fill(password!);
  const response = page.waitForResponse(
    (r) => r.url().endsWith('/api/auth/login/') && r.request().method() === 'POST',
  );
  await page.getByLabel('Password', { exact: true }).press('Enter');
  await expect(
    page.getByRole('heading', { name: 'A little clarity goes a long way.' }),
  ).toBeVisible();
  return (await (await response).json()).access as string;
}

test('manager completes employee and task lifecycle; filters, summary and persistence agree', async ({
  page,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await login(page);
  await page.screenshot({ path: 'test-results/dashboard-desktop.png', fullPage: true });
  await page.getByRole('link', { name: 'People', exact: true }).click();
  await page.getByLabel('Full name', { exact: true }).fill('Interview Tester');
  await page.getByLabel('Email address', { exact: true }).fill('interview-tester@example.test');
  await page.getByRole('button', { name: 'Add employee', exact: true }).click();
  await expect(page.getByText('Employee saved.', { exact: true })).toBeVisible();
  await expect(page.getByLabel('Full name', { exact: true })).toHaveValue('');
  await expect(page.getByLabel('Email address', { exact: true })).toHaveValue('');
  await expect(page.locator('mat-error')).toHaveCount(0);
  await page.getByRole('button', { name: 'Add employee', exact: true }).click();
  await expect(page.locator('mat-error')).toHaveCount(2);
  await expect(page.getByText('Employee saved.', { exact: true })).toHaveCount(0);
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await page.getByRole('link', { name: 'Create task' }).click();
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(page.getByText('Please select an employee.', { exact: true })).toBeVisible();
  await page.getByLabel('Task title', { exact: true }).fill('Interview acceptance task');
  await page
    .getByLabel('Description', { exact: true })
    .fill('Verify end-to-end ownership and validation.');
  await page.getByRole('combobox', { name: 'Assigned employee', exact: true }).click();
  await page.getByRole('option', { name: 'Interview Tester' }).click();
  const today = await page.locator('.topbar-date').textContent();
  await page
    .getByRole('textbox', { name: 'Due date', exact: true })
    .fill(today!.trim().slice(0, 10));
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Interview acceptance task', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Search tasks', { exact: true }).fill('acceptance');
  await expect(page.locator('tbody tr')).toHaveCount(1);
  await page.getByRole('link', { name: 'Interview acceptance task', exact: true }).click();
  await page.getByRole('combobox', { name: 'Status', exact: true }).click();
  await page.getByRole('option', { name: 'Completed', exact: true }).click();
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  const row = page.getByRole('row').filter({ hasText: 'Interview acceptance task' });
  await expect(row.getByText('Completed', { exact: true })).toBeVisible();
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
  expect(await page.evaluate(() => Object.keys(localStorage))).toEqual([]);
  expect(await page.evaluate(() => Object.keys(sessionStorage))).toEqual([]);
  const cookies = await page.context().cookies();
  const refresh = cookies.find((cookie) => cookie.name === 'doqfy_refresh');
  expect(refresh?.httpOnly).toBe(true);
  expect(refresh?.path).toBe('/api/auth/');
  await page.getByRole('link', { name: 'People', exact: true }).click();
  await page.getByRole('button', { name: 'Delete Interview Tester', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('Reassign');
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await row.getByRole('button', { name: 'Delete Interview acceptance task', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Interview acceptance task', exact: true }),
  ).toHaveCount(0);
  await page.getByRole('link', { name: 'People', exact: true }).click();
  await page.getByRole('button', { name: 'Delete Interview Tester', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
  await expect(page.getByText('interview-tester@example.test', { exact: true })).toHaveCount(0);
  await page.getByRole('button', { name: 'Sign out', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Sign in to your workspace' })).toBeVisible();
  expect(errors).toEqual([]);
});

test('Back preserves saved employees and protects drafts, pending saves and editor replacement', async ({
  page,
}) => {
  const token = await login(page);
  const headers = { Authorization: `Bearer ${token}` };
  const email = `navigation-${Date.now()}@example.test`;
  let employeeId: number | undefined;
  let finishSave = () => {};
  const saveGate = new Promise<void>((resolve) => {
    finishSave = resolve;
  });
  try {
    await page.getByRole('link', { name: 'People', exact: true }).click();
    await page.getByLabel('Full name', { exact: true }).fill('Navigation fixture');
    await page.getByLabel('Email address', { exact: true }).fill(email);
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await page.getByRole('button', { name: 'Stay and keep editing', exact: true }).click();
    await expect(page).toHaveURL(/\/employees$/);
    await expect(page.getByLabel('Full name', { exact: true })).toHaveValue('Navigation fixture');
    await page.getByRole('button', { name: 'Sign out', exact: true }).click();
    await page.getByRole('button', { name: 'Stay and keep editing', exact: true }).click();
    await expect(page.getByLabel('Email address', { exact: true })).toHaveValue(email);

    await page.route('**/api/employees/', async (route) => {
      if (route.request().method() === 'POST') await saveGate;
      await route.continue();
    });
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/employees/') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Add employee', exact: true }).click();
    await expect(page.getByRole('button', { name: 'Go back', exact: true })).toBeDisabled();
    await page.getByRole('link', { name: 'Tasks', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Save in progress');
    await page.getByRole('button', { name: 'Keep waiting', exact: true }).click();
    await expect(page).toHaveURL(/\/employees$/);
    finishSave();
    employeeId = (await (await saved).json()).id;
    await expect(page.getByText('Employee saved.', { exact: true })).toBeVisible();
    await expect(page.locator('mat-error')).toHaveCount(0);
    await page.getByRole('button', { name: 'Go back', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    await page.getByRole('link', { name: 'People', exact: true }).click();
    await expect(page.getByText(email, { exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Edit Navigation fixture', exact: true }).click();
    await page.getByLabel('Full name', { exact: true }).fill('Unsaved rename');
    await page.getByRole('button', { name: 'Edit Alice Chen', exact: true }).click();
    await page.getByRole('button', { name: 'Stay and keep editing', exact: true }).click();
    await expect(page.getByLabel('Full name', { exact: true })).toHaveValue('Unsaved rename');
    await page.getByRole('button', { name: 'Cancel', exact: true }).click();
    await page.getByRole('button', { name: 'Leave without saving', exact: true }).click();
    await expect(page.getByLabel('Full name', { exact: true })).toHaveValue('');
    await expect(page.locator('mat-error')).toHaveCount(0);
    const employee = await page.request.get(`/api/employees/${employeeId}/`, { headers });
    expect((await employee.json()).name).toBe('Navigation fixture');
  } finally {
    finishSave();
    await page.unrouteAll({ behavior: 'wait' });
    // Look up the owned fixture even when an assertion fails immediately after the save.
    if (!employeeId) {
      const found = await (
        await page.request.get(`/api/employees/?search=${encodeURIComponent(email)}`, { headers })
      ).json();
      employeeId = found.results?.find((person: { email: string }) => person.email === email)?.id;
    }
    if (employeeId) await page.request.delete(`/api/employees/${employeeId}/`, { headers });
  }
});

test('Back, browser history and refresh protect task drafts and retain list filters', async ({
  page,
}) => {
  await login(page);
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await page.getByLabel('Search tasks', { exact: true }).fill('vendor');
  await expect(page).toHaveURL(/search=vendor/);
  const listUrl = page.url();
  await page.getByRole('link', { name: 'Review vendor agreement', exact: true }).click();
  await page.getByLabel('Description', { exact: true }).fill('Unsaved navigation draft');
  const editUrl = page.url();
  await page.evaluate(() => history.back());
  await page.getByRole('button', { name: 'Stay and keep editing', exact: true }).click();
  await expect(page).toHaveURL(editUrl);
  await expect(page.getByLabel('Description', { exact: true })).toHaveValue(
    'Unsaved navigation draft',
  );

  const refreshDialog = page.waitForEvent('dialog');
  await page.evaluate(() => {
    setTimeout(() => location.reload(), 0);
  });
  const dialog = await refreshDialog;
  expect(dialog.type()).toBe('beforeunload');
  await dialog.dismiss();
  await expect(page).toHaveURL(editUrl);
  await expect(page.getByLabel('Description', { exact: true })).toHaveValue(
    'Unsaved navigation draft',
  );

  await page.getByRole('button', { name: 'Go back', exact: true }).click();
  await page.getByRole('button', { name: 'Leave without saving', exact: true }).click();
  await expect(page).toHaveURL(listUrl);
  await expect(page.getByLabel('Search tasks', { exact: true })).toHaveValue('vendor');
  await page.getByRole('link', { name: 'Create task' }).click();
  await page.getByRole('combobox', { name: 'Assigned employee', exact: true }).click();
  await page.getByRole('option', { name: 'Alice Chen' }).click();
  await page.getByRole('link', { name: 'Cancel', exact: true }).click();
  await page.getByRole('button', { name: 'Stay and keep editing', exact: true }).click();
  await expect(page.getByRole('combobox', { name: 'Assigned employee', exact: true })).toHaveValue(
    'Alice Chen',
  );
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await page.getByRole('button', { name: 'Leave without saving', exact: true }).click();
  await expect(page).toHaveURL(/\/tasks$/);
});

test('Back has a safe direct-load fallback and stays visible when scrolling on mobile', async ({
  page,
  context,
}) => {
  await login(page);
  const direct = await context.newPage();
  await direct.setViewportSize({ width: 360, height: 740 });
  await direct.goto('/tasks/new');
  await expect(direct.getByRole('heading', { name: 'Create a task', exact: true })).toBeVisible();
  await direct.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const back = direct.getByRole('button', { name: 'Go back', exact: true });
  await expect(back).toBeInViewport();
  await direct.screenshot({ path: 'test-results/back-mobile.png' });
  await back.click();
  await expect(direct).toHaveURL(/\/tasks$/);
  await back.click();
  await expect(direct).toHaveURL(/\/dashboard$/);
  await expect(back).toBeDisabled();
  await direct.getByRole('link', { name: 'Tasks', exact: true }).click();
  await direct.getByRole('link', { name: 'Overview', exact: true }).click();
  await direct.reload();
  await direct.getByRole('button', { name: 'Go back', exact: true }).click();
  await expect(direct).toHaveURL(/\/tasks$/);
  await direct.close();
});

test('finishing a task save closes a navigation warning and reaches the saved task', async ({
  page,
}) => {
  const token = await login(page);
  const headers = { Authorization: `Bearer ${token}` };
  const title = `Pending-save navigation ${Date.now()}`;
  let taskId: number | undefined;
  let finishSave = () => {};
  const saveGate = new Promise<void>((resolve) => {
    finishSave = resolve;
  });
  try {
    await page.getByRole('link', { name: 'Tasks', exact: true }).click();
    await page.getByRole('link', { name: 'Create task' }).click();
    await page.getByLabel('Task title', { exact: true }).fill(title);
    await page.getByRole('combobox', { name: 'Assigned employee', exact: true }).click();
    await page.getByRole('option', { name: 'Alice Chen' }).click();
    const today = (await page.locator('.topbar-date').textContent())!.trim().slice(0, 10);
    await page.getByRole('textbox', { name: 'Due date', exact: true }).fill(today);
    await page.route('**/api/tasks/', async (route) => {
      if (route.request().method() === 'POST') await saveGate;
      await route.continue();
    });
    const saved = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/tasks/') && response.request().method() === 'POST',
    );
    await page.getByRole('button', { name: 'Create task', exact: true }).click();
    await page.getByRole('link', { name: 'People', exact: true }).click();
    await expect(page.getByRole('dialog')).toContainText('Save in progress');
    finishSave();
    taskId = (await (await saved).json()).id;
    await expect(page).toHaveURL(/\/tasks$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
  } finally {
    finishSave();
    await page.unrouteAll({ behavior: 'wait' });
    if (taskId) await page.request.delete(`/api/tasks/${taskId}/`, { headers });
  }
});

test('employee scope, mobile layout and direct-route protection', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await login(page, 'alice');
  await expect(page.getByRole('link', { name: 'People', exact: true })).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Create task' })).toHaveCount(0);
  await page.screenshot({ path: 'test-results/dashboard-mobile.png', fullPage: true });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(page.locator('tbody')).not.toContainText('Bob Patel');
  await page.getByRole('link', { name: 'Review vendor agreement', exact: true }).click();
  await expect(page.getByText('Only a manager can reassign.')).toBeVisible();
  await expect(page.getByRole('combobox', { name: 'Assigned employee', exact: true })).toHaveCount(
    0,
  );
  await page.getByLabel('Description', { exact: true }).fill('Employee update verified.');
  await page.getByRole('button', { name: 'Save changes', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Tasks', exact: true })).toBeVisible();
  await page.goto('/employees');
  await expect(page).toHaveURL(/tasks/);
});

test('uncertain task write keeps data and offers verification without automatic retry', async ({
  page,
}) => {
  const token = await login(page);
  await page.goto('/tasks/new');
  await page.getByLabel('Task title', { exact: true }).fill('Retain this input');
  await page.getByRole('combobox', { name: 'Assigned employee', exact: true }).click();
  await page.getByRole('option', { name: 'Alice Chen' }).click();
  const today = await page.locator('.topbar-date').textContent();
  await page
    .getByRole('textbox', { name: 'Due date', exact: true })
    .fill(today!.trim().slice(0, 10));
  let writes = 0;
  let savedId = 0;
  await page.route('**/api/tasks/', async (route) => {
    if (route.request().method() === 'POST') {
      writes++;
      const saved = await route.fetch();
      expect(saved.status()).toBe(201);
      savedId = (await saved.json()).id;
      await route.abort();
    } else await route.continue();
  });
  await page.getByRole('button', { name: 'Create task', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Check saved tasks' })).toBeVisible();
  await expect(page.getByLabel('Task title', { exact: true })).toHaveValue('Retain this input');
  expect(writes).toBe(1);
  const saved = await page.request.get(`/api/tasks/${savedId}/`, {
    headers: { Authorization: `Bearer ${token}` },
  });
  expect((await saved.json()).title).toBe('Retain this input');
  const popup = page.waitForEvent('popup');
  await page.getByRole('link', { name: 'Check saved tasks' }).click();
  const records = await popup;
  await expect(records.getByRole('link', { name: 'Retain this input', exact: true })).toBeVisible();
  await records.close();
  await expect(page.getByLabel('Task title', { exact: true })).toHaveValue('Retain this input');
  await page.request.delete(`/api/tasks/${savedId}/`, {
    headers: { Authorization: `Bearer ${token}` },
  });
});

test('read failure is distinct from an empty list and can recover', async ({ page }) => {
  await login(page);
  await page.route('**/api/tasks/?**', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: '{"detail":"Unavailable"}',
    }),
  );
  await page.route('**/api/tasks/', (route) =>
    route.fulfill({
      status: 503,
      contentType: 'application/json',
      body: '{"detail":"Unavailable"}',
    }),
  );
  await page.getByRole('link', { name: 'Tasks', exact: true }).click();
  await expect(page.getByRole('alert')).toContainText('unavailable');
  await expect(page.getByText('No tasks to show', { exact: true })).toHaveCount(0);
  await page.unrouteAll();
  await page.getByRole('button', { name: 'Retry', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Review vendor agreement', exact: true }),
  ).toBeVisible();
  await page.getByLabel('Search tasks', { exact: true }).fill('no-matching-task-xyz');
  await expect(page.getByText('No tasks to show', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Reset', exact: true }).click();
  await expect(
    page.getByRole('link', { name: 'Review vendor agreement', exact: true }),
  ).toBeVisible();
});

test('combined filters and cursor navigation work beyond the first page', async ({ page }) => {
  const token = await login(page);
  const headers = { Authorization: `Bearer ${token}` };
  const people = await (await page.request.get('/api/employees/', { headers })).json();
  const alice = people.results.find((person: { name: string }) => person.name === 'Alice Chen');
  const today = (await page.locator('.topbar-date').textContent())!.trim().slice(0, 10);
  const ids: number[] = [];
  try {
    for (let i = 0; i < 26; i++) {
      const response = await page.request.post('/api/tasks/', {
        headers,
        data: {
          title: `Pagination fixture ${i}`,
          assigned_to: alice.id,
          priority: 'High',
          status: 'Pending',
          due_date: today,
        },
      });
      expect(response.status()).toBe(201);
      ids.push((await response.json()).id);
    }
    await page.goto('/tasks?search=Pagination%20fixture&status=Pending&priority=High');
    await expect(page.locator('tbody tr')).toHaveCount(25);
    await page.getByRole('button', { name: 'Filter by employee', exact: true }).click();
    await page.getByRole('combobox', { name: 'Assigned employee', exact: true }).click();
    await page.getByRole('option', { name: 'Alice Chen' }).click();
    await expect(page.locator('tbody tr')).toHaveCount(25);
    await page.getByRole('button', { name: 'Next →', exact: true }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await expect(page.locator('tbody')).toContainText('Pagination fixture 0');
    await page.getByRole('button', { name: 'Delete Pagination fixture 0', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(page.locator('tbody tr')).toHaveCount(1);
    await page.getByRole('button', { name: 'Delete Pagination fixture 0', exact: true }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('tbody tr')).toHaveCount(25);
  } finally {
    for (const id of ids) await page.request.delete(`/api/tasks/${id}/`, { headers });
  }
});

test('layouts stay usable at 360px and 768px and missing records are explicit', async ({
  page,
}) => {
  await login(page);
  for (const width of [360, 768]) {
    await page.setViewportSize({ width, height: 900 });
    for (const path of ['/dashboard', '/tasks', '/tasks/new', '/employees', '/change-password']) {
      await page.goto(path);
      await expect(page.getByRole('main')).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(
        true,
      );
    }
  }
  await page.goto('/tasks/999999999/edit');
  await expect(page.getByRole('alert')).toContainText('no longer available');
});

test('employee picker pages, searches and preserves an off-page current assignee', async ({
  page,
}) => {
  const token = await login(page);
  const headers = { Authorization: `Bearer ${token}` };
  const ids: number[] = [];
  try {
    for (let i = 0; i < 26; i++) {
      const response = await page.request.post('/api/employees/', {
        headers,
        data: { name: `Picker fixture ${i}`, email: `picker-${i}@example.test` },
      });
      expect(response.status()).toBe(201);
      ids.push((await response.json()).id);
    }
    const tasks = await (
      await page.request.get('/api/tasks/?search=Review%20vendor%20agreement', { headers })
    ).json();
    await page.goto(`/tasks/${tasks.results[0].id}/edit`);
    await expect(
      page.getByRole('combobox', { name: 'Assigned employee', exact: true }),
    ).toHaveValue('Alice Chen');
    await page.getByRole('button', { name: 'Next employees', exact: true }).click();
    await expect(
      page.getByRole('button', { name: 'Previous employees', exact: true }),
    ).toBeEnabled();
    await page
      .getByRole('combobox', { name: 'Assigned employee', exact: true })
      .fill('Picker fixture 0');
    await page.getByRole('combobox', { name: 'Assigned employee', exact: true }).click();
    await expect(page.getByRole('option', { name: 'Picker fixture 0' })).toBeVisible();
    await page.getByRole('option', { name: 'Picker fixture 0' }).click();
    await expect(
      page.getByRole('combobox', { name: 'Assigned employee', exact: true }),
    ).toHaveValue('Picker fixture 0');
  } finally {
    for (const id of ids) await page.request.delete(`/api/employees/${id}/`, { headers });
  }
});

test.describe('Employee onboarding', () => {
  test.use({ timezoneId: 'Pacific/Kiritimati' });
  test('manager provisions a login; autocomplete and calendar assign work; employee changes passwords', async ({
    page,
  }) => {
    const token = await login(page);
    const headers = { Authorization: `Bearer ${token}` };
    const email = `onboarding-${Date.now()}@example.test`;
    const title = `Onboarding task ${Date.now()}`;
    let employeeId: number | undefined;
    let taskId: number | undefined;
    try {
      await page.getByRole('link', { name: 'People', exact: true }).click();
      await page.getByLabel('Full name', { exact: true }).fill('Onboarding Colleague');
      await page.getByLabel('Email address', { exact: true }).fill(email);
      const created = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/employees/') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Add employee', exact: true }).click();
      employeeId = (await (await created).json()).id;
      const username = await page.getByTestId('new-username').innerText();
      const temporary = await page.getByTestId('temporary-password').innerText();
      expect(temporary.length).toBeGreaterThanOrEqual(18);
      await expect(page.locator('mat-error')).toHaveCount(0);
      await page.getByRole('button', { name: 'Hide login details' }).click();
      await expect(page.getByTestId('temporary-password')).toHaveCount(0);
      await page.getByRole('link', { name: 'Tasks', exact: true }).click();
      await page.getByRole('link', { name: 'Create task' }).click();
      await page.getByLabel('Task title', { exact: true }).fill(title);
      const assignee = page.getByRole('combobox', { name: 'Assigned employee', exact: true });
      await expect(page.locator('app-employee-picker input')).toHaveCount(1);
      await assignee.fill('nonexistent-employee-example');
      await expect(page.getByRole('option', { name: 'No matching employees' })).toBeVisible();
      await page.getByRole('button', { name: 'Create task', exact: true }).click();
      await expect(page.getByText('Please select an employee.', { exact: true })).toBeVisible();
      await assignee.fill(email);
      await expect(
        page.getByRole('option', { name: `Onboarding Colleague ${email}`, exact: true }),
      ).toBeVisible();
      await assignee.press('ArrowDown');
      await assignee.press('Enter');
      await expect(assignee).toHaveValue('Onboarding Colleague');
      const today = (await page.locator('.topbar-date').textContent())!.trim().slice(0, 10);
      await page.getByRole('textbox', { name: 'Due date', exact: true }).fill(today);
      await expect(page.getByRole('textbox', { name: 'Due date', exact: true })).toHaveAttribute(
        'min',
        today,
      );
      await page.getByRole('button', { name: 'Choose due date', exact: true }).click();
      const dateLabel = new Intl.DateTimeFormat('en-US', {
        dateStyle: 'long',
        timeZone: 'UTC',
      }).format(new Date(`${today}T12:00:00Z`));
      await page.getByRole('button', { name: dateLabel, exact: true }).click();
      await expect(page.getByRole('textbox', { name: 'Due date', exact: true })).toHaveValue(today);
      const saved = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/tasks/') && response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Create task', exact: true }).click();
      const task = await (await saved).json();
      taskId = task.id;
      expect(task.due_date).toBe(today);
      expect(task.assigned_to).toBe(employeeId);
      await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
      await page.getByRole('button', { name: 'Sign out', exact: true }).click();
      await page.getByLabel('Username', { exact: true }).fill(username);
      await page.getByLabel('Password', { exact: true }).fill(temporary);
      await page.getByLabel('Password', { exact: true }).press('Enter');
      await expect(
        page.getByRole('heading', { name: 'Set your password', exact: true }),
      ).toBeVisible();
      await expect(page.getByRole('link', { name: 'Tasks', exact: true })).toHaveCount(0);
      await page.goto('/tasks');
      await expect(page).toHaveURL(/change-password/);
      // Keep the valid password independent of the account's personal details.
      const newPassword = 'Cedar!Orbit7-River#Quartz2';
      await page.getByLabel('Current password', { exact: true }).fill(temporary);
      await page.getByLabel('New password', { exact: true }).fill(email);
      await page.getByLabel('Confirm new password', { exact: true }).fill('does-not-match');
      await page.getByRole('button', { name: 'Save password', exact: true }).click();
      await expect(page.getByText('New passwords do not match.')).toBeVisible();
      await page.getByLabel('Confirm new password', { exact: true }).fill(email);
      await page.getByRole('button', { name: 'Save password', exact: true }).click();
      await expect(page.getByRole('alert')).toContainText(
        'The password is too similar to the email address.',
      );
      await expect(page).toHaveURL(/change-password/);
      await page.getByLabel('New password', { exact: true }).fill(newPassword);
      await page.getByLabel('Confirm new password', { exact: true }).fill(newPassword);
      const passwordChanged = page.waitForResponse(
        (response) =>
          response.url().endsWith('/api/auth/change-password/') &&
          response.request().method() === 'POST',
      );
      await page.getByRole('button', { name: 'Save password', exact: true }).click();
      expect((await passwordChanged).status()).toBe(204);
      await expect(
        page.getByText('Password changed. Sign in with your new password.'),
      ).toBeVisible();
      await page.getByLabel('Username', { exact: true }).fill(username);
      await page.getByLabel('Password', { exact: true }).fill(newPassword);
      await page.getByLabel('Password', { exact: true }).press('Enter');
      await expect(
        page.getByRole('heading', { name: 'A little clarity goes a long way.' }),
      ).toBeVisible();
      await page.getByRole('link', { name: 'Tasks', exact: true }).click();
      await expect(page.getByRole('link', { name: title, exact: true })).toBeVisible();
      await expect(page.locator('tbody tr')).toHaveCount(1);
      await page.getByRole('link', { name: 'Change password', exact: true }).click();
      await expect(
        page.getByRole('heading', { name: 'Change password', exact: true }),
      ).toBeVisible();
      await page.getByLabel('Current password', { exact: true }).fill(newPassword);
      await page.getByLabel('New password', { exact: true }).fill(`${newPassword}-again`);
      await page.getByLabel('Confirm new password', { exact: true }).fill(`${newPassword}-again`);
      await page.getByRole('button', { name: 'Save password', exact: true }).click();
      await expect(
        page.getByText('Password changed. Sign in with your new password.'),
      ).toBeVisible();
    } finally {
      if (taskId) await page.request.delete(`/api/tasks/${taskId}/`, { headers });
      if (employeeId) await page.request.delete(`/api/employees/${employeeId}/`, { headers });
    }
  });
});
