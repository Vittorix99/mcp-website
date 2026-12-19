from config.firebase_config import bucket


class DocumentsService:
    """Holds the storage of the generated member documents, for their removal."""

    def __init__(self, storage=bucket):
        self.storage = storage
