import path from "node:path";
import serverless from "serverless-http";
import { createApp } from "./app";

// AWS Lambda entry point, behind a function URL. The built client is packed
// next to this file (see scripts/package-lambda.sh).
process.env.CLIENT_DIST ??= path.join(__dirname, "client");

export const handler = serverless(createApp());
