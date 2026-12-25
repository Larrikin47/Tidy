import { test, expect, type Page } from '@playwright/test';
import {
  apiSignUp,
  logInThroughUi,
  uniqueEmail,
} from './helpers';

const FORBIDDEN_COPY =
  /supabase|mailer|autoconfirm|confirm email|confirmation email|project settings|provider settings|\bsettings\b|\bprovider\b|turn off|disable confirmation/i;

async function expectNoProviderCopy(page: Page) {
  const text = await page.locator('body').innerText();
  expect(text).not.toMatch(FORBIDDEN_COPY);
}

test.describe('auth and appearance UX', () => {
  test('dark mode follows the system by default, toggles, persists, and syncs the theme colour', async ({
    page,
    browser,
  }) => {
    const baseURL =
      (test.info().project.use.baseURL as string | undefined) ?? 'http://127.0.0.1:4173';

    // A fresh browser with a dark system preference starts in dark mode.
    const darkContext = await browser.newContext({
      baseURL,
      colorScheme: 'dark',
    });
    const darkPage = await darkContext.newPage();
    await darkPage.goto('/login');
    await expect(darkPage.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
    await expect(darkPage.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(darkPage.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#121815',
    );
    await expect(
      darkPage.getByRole('button', { name: 'Switch to light mode' }),
    ).toBeVisible();
    await darkContext.close();

    // A fresh browser with a light system preference starts in light mode.
    // This context's default (light) preference is what the main page uses.
    const account = await apiSignUp(uniqueEmail('theme'));
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#f4efe4',
    );

    // Toggling to dark updates the root attribute, meta colour and storage.
    await page.getByRole('button', { name: 'Switch to dark mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#121815',
    );
    expect(await page.evaluate(() => window.localStorage.getItem('tidy-theme'))).toBe('dark');

    // It survives a reload and follows the visitor onto the signed-in app.
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    await expect(
      page.getByRole('button', { name: 'Switch to light mode' }),
    ).toBeVisible();

    await logInThroughUi(page, account.email, account.password);
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');

    // Toggling back to light persists as well.
    await page.getByRole('button', { name: 'Switch to light mode' }).click();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute(
      'content',
      '#f4efe4',
    );
    expect(await page.evaluate(() => window.localStorage.getItem('tidy-theme'))).toBe('light');

    await page.reload();
    await expect(page.getByRole('heading', { name: 'Your lists' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    await expect(
      page.getByRole('button', { name: 'Switch to dark mode' }),
    ).toBeVisible();
  });

  test('password-reset request and email-link landing pages explain themselves without provider copy', async ({
    page,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
    await expectNoProviderCopy(page);

    // The address typed on login is carried into the forgot-password screen.
    await page.getByLabel('Email').fill('  Tidy.Reset@Example.com ');
    await page.getByRole('link', { name: 'Forgot password?' }).click();
    await expect(page).toHaveURL(/\/forgot-password$/);
    await expect(page.getByRole('heading', { name: 'Reset your password' })).toBeVisible();
    const emailInput = page.getByLabel('Email');
    await expect(emailInput).toHaveValue('tidy.reset@example.com');
    await expectNoProviderCopy(page);

    // Validation stops bad input before any email request is made.
    await emailInput.fill('');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('Enter your email address.')).toBeVisible();
    await expect(emailInput).toBeFocused();

    await emailInput.fill('not-an-email');
    await page.getByRole('button', { name: 'Send reset link' }).click();
    await expect(page.getByText('Enter a valid email address.')).toBeVisible();
    await expect(emailInput).toBeFocused();
    await expectNoProviderCopy(page);

    // Going back keeps the address for correction on login.
    await page.getByRole('link', { name: 'Back to login' }).click();
    await expect(page.getByRole('heading', { name: 'Log in to Tidy' })).toBeVisible();
    await expect(page.getByLabel('Email')).toHaveValue('not-an-email');

    // Opening an email link without its token shows a calm explanation, not a form.
    await page.goto('/auth/confirm');
    await expect(page.getByRole('heading', { name: 'This link didn’t work' })).toBeVisible();
    await expect(page.getByText(/missing its verification details/i)).toBeVisible();
    await expectNoProviderCopy(page);

    // A reset-password page without a recovery session can't set a password.
    await page.goto('/reset-password');
    await expect(
      page.getByRole('heading', { name: 'That reset link didn’t work' }),
    ).toBeVisible();
    await expect(page.getByLabel('New password')).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Request a new link' })).toBeVisible();
    await expectNoProviderCopy(page);
  });
});
