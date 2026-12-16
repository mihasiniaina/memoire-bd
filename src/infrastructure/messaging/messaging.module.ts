import { Global, Module } from '@nestjs/common';
import { EventPublisher } from './event-publisher.js';
import { RabbitMqPublisher } from './rabbitmq.publisher.js';

@Global()
@Module({
  providers: [{ provide: EventPublisher, useClass: RabbitMqPublisher }],
  exports: [EventPublisher],
})
export class MessagingModule {}
