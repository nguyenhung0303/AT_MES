import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { CycleResultModule } from './modules/vision/cycle-result/cycle-result.module';
import { MachineModule } from './modules/vision/machine/machine.module';
import { FilesModule } from './modules/files/files.module';
import { AuthModule } from './modules/auth/auth.module';
import { VisionOtpModule } from './modules/vision-config/vision-otp.module';
import { VisionConfigModule } from './modules/vision-config/vision-config.module';
import { AdminModule } from './modules/admin/admin.module';



@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get('DB_HOST'),
        port: Number(config.get('DB_PORT')),
        username: config.get('DB_USER'),
        password: config.get('DB_PASSWORD'),
        database: config.get('DB_NAME'),
        autoLoadEntities: true,
        synchronize: true, // chỉ dùng khi phát triển
      }),
    }),
    TypeOrmModule.forRootAsync({
  name: 'vision',
  inject: [ConfigService],
  useFactory: (config: ConfigService) => ({
    name: 'vision',
    type: 'mssql',
    host: config.get('VISION_DB_HOST'),
    port: Number(config.get('VISION_DB_PORT')),
    username: config.get('VISION_DB_USER'),
    password: config.get('VISION_DB_PASSWORD'),
    database: config.get('VISION_DB_NAME'),
    autoLoadEntities: true,
    synchronize: false, // QUAN TRỌNG: không để TypeORM sửa bảng của bạn
    options: { encrypt: false, trustServerCertificate: true },
  }),
}),
    CycleResultModule,
    MachineModule,
    FilesModule,
    AuthModule,
    AdminModule,
    VisionConfigModule,
    VisionOtpModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
