import { createApp } from "./app";
import { env } from "./lib/env";

createApp().listen(env.port, () => {
  // eslint-disable-next-line no-console
  console.log(`Kinweb API on :${env.port}`);
});
