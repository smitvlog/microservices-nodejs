// shared/messageBus.js
// In-memory EventEmitter-based message bus
// This SIMULATES what Kafka / RabbitMQ does in production
// In production: replace emit() with kafka.producer.send() and on() with kafka.consumer.subscribe()

const EventEmitter = require('events');
const logger = require('./logger');

class MessageBus extends EventEmitter {
  constructor() {
    super();
    this.setMaxListeners(50); // Allow many subscribers
  }

  /**
   * Publish an event to all subscribers
   * Equivalent to: kafka.producer.send({ topic, messages: [{ value }] })
   * @param {string} event - Topic name (e.g., 'order:created')
   * @param {object} data  - Payload
   */
  publish(event, data) {
    logger.event('MessageBus', event, data);
    this.emit(event, data);
  }

  /**
   * Subscribe to an event
   * Equivalent to: kafka.consumer.subscribe({ topic })
   * @param {string} event    - Topic name
   * @param {function} handler - Callback function
   */
  subscribe(event, handler) {
    this.on(event, handler);
    logger.info('MessageBus', `Subscribed to: ${event}`);
  }
}

// Singleton — all services share same instance (in monorepo dev mode)
// In production each service has its own Kafka client connecting to the same Kafka cluster
const bus = new MessageBus();

module.exports = bus;
