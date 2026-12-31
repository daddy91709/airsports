import { defineConfig } from '@playwright/test';

const isCI = Boolean(process.env.CI);

export default defineConfig({
  testDir: './tests/e2e',
  // CI runners render in software on few cores
  timeout: isCI ? 150000 : 60000,
  // Lets --shard split the single spec file; one worker because the server ports are fixed
  fullyParallel: true,
  workers: 1,
  forbidOnly: isCI,
  retries: isCI ? 1 : 0,
  reporter: isCI ? [['list'], ['github']] : [['list']],
  use: {
    headless: true,
    trace: isCI ? 'on-first-retry' : 'off',
    viewport: { width: 1280, height: 720 },
    launchOptions: {
      args: [
        '--use-gl=angle',
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
      ],
    },
  },
});
