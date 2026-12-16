import { describe, expect, it } from 'vitest';
import { loadQueueConfig } from '../../src/config/index.js';

const SQS = {
  QUEUE_DRIVER: 'sqs',
  SQS_QUEUE_URL:
    'https://sqs.ap-southeast-1.amazonaws.com/123456789012/rapiddispatch-notifications',
};

describe('loadQueueConfig', () => {
  it('defaults to the in-memory queue', () => {
    expect(loadQueueConfig({})).toEqual({ driver: 'memory' });
  });

  it('leaves consuming to the worker unless SQS_CONSUMER_IN_API is set', () => {
    expect(loadQueueConfig({ ...SQS, AWS_REGION: 'ap-southeast-1' })).toEqual({
      driver: 'sqs',
      region: 'ap-southeast-1',
      endpoint: undefined,
      queueUrl: SQS.SQS_QUEUE_URL,
      consumeInApi: false,
    });
  });

  it('reads SQS_CONSUMER_IN_API=true', () => {
    expect(loadQueueConfig({ ...SQS, SQS_CONSUMER_IN_API: 'true' })).toMatchObject({
      consumeInApi: true,
    });
  });

  it('rejects anything but "true" or "false"', () => {
    expect(() => loadQueueConfig({ ...SQS, SQS_CONSUMER_IN_API: 'yes' })).toThrow(
      /SQS_CONSUMER_IN_API: must be "true" or "false"/,
    );
  });

  it('still requires SQS_QUEUE_URL for the sqs driver', () => {
    expect(() => loadQueueConfig({ QUEUE_DRIVER: 'sqs' })).toThrow(
      /SQS_QUEUE_URL: is required when QUEUE_DRIVER=sqs/,
    );
  });
});
