import { Global, Module } from '@nestjs/common';
import { ENV, loadDotEnv, parseEnv } from './env.js';

@Global()
@Module({
  providers: [
    {
      provide: ENV,
      useFactory: () => {
        loadDotEnv();
        return parseEnv();
      },
    },
  ],
  exports: [ENV],
})
export class ConfigModule {}
