LOCATION_MIN_INTERVAL = 0.8
LOCATION_MAX_RETRIES = 5
LOCATION_BASE_DELAY = 1.0
LOCATION_MAX_DELAY = 30.0
# The worker trigger runs with a 60 s limit: it stops starting new sends after this long and re-queues the job.
# The margin covers one last participant with all its retries (about 15 s of waiting).
LOCATION_BATCH_SECONDS = 35.0
