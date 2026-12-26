import { NestFactory } from '@nestjs/core';
import { Logger } from 'nestjs-pino';
import { AppModule } from './app.module.js';
import { configureApp } from './bootstrap.js';
import { ENV, type Env } from './config/env.js';

const app = await NestFactory.create(AppModule, { bufferLogs: true });
const env = app.get<Env>(ENV);

app.useLogger(app.get(Logger));
configureApp(app);
app.enableShutdownHooks();

await app.listen(env.API_PORT, env.API_HOST);
app.get(Logger).log(`API listening on http://${env.API_HOST}:${env.API_PORT}`);
