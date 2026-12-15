#!/usr/bin/env bash
# Runs inside LocalStack once it is ready (/etc/localstack/init/ready.d).
# Creates the notifications queue and its dead-letter queue (scoping doc 8.2).
set -euo pipefail

REGION="${AWS_DEFAULT_REGION:-ap-south-1}"
QUEUE="rapiddispatch-notifications"
DLQ="${QUEUE}-dlq"

echo "[init-sqs] creating ${DLQ}"
dlq_url=$(awslocal sqs create-queue --region "$REGION" --queue-name "$DLQ" \
  --query QueueUrl --output text)
dlq_arn=$(awslocal sqs get-queue-attributes --region "$REGION" --queue-url "$dlq_url" \
  --attribute-names QueueArn --query Attributes.QueueArn --output text)

# Messages that fail 3 receives move to the DLQ instead of looping forever.
echo "[init-sqs] creating ${QUEUE} (redrive -> ${DLQ}, maxReceiveCount=3)"
awslocal sqs create-queue --region "$REGION" --queue-name "$QUEUE" \
  --attributes "{\"VisibilityTimeout\":\"30\",\"RedrivePolicy\":\"{\\\"deadLetterTargetArn\\\":\\\"${dlq_arn}\\\",\\\"maxReceiveCount\\\":\\\"3\\\"}\"}" \
  >/dev/null

echo "[init-sqs] ready: $(awslocal sqs get-queue-url --region "$REGION" --queue-name "$QUEUE" --query QueueUrl --output text)"
