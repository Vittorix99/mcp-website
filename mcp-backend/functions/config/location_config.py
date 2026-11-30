LOCATION_MIN_INTERVAL = 0.8
LOCATION_MAX_RETRIES = 5
LOCATION_BASE_DELAY = 1.0
LOCATION_MAX_DELAY = 30.0
# Measured from worker entry, including loading. Stop new participants at 35 s;
# bound provider calls and retry waits to 50 s, leaving 10 s for persistence/re-queue.
LOCATION_BATCH_SECONDS = 35.0
LOCATION_SEND_DEADLINE_SECONDS = 50.0
