import { createApp } from "./app";
import { env } from "./lib/env";

createApp().listen(env.port, () => {
  // eslint-disable-next-line no-console
  console.log(`My Family Tree API on :${env.port}`);
});
