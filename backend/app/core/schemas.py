from pydantic import BaseModel, model_validator
from typing import Optional, Any
import uuid

class StandardResponseMixin(BaseModel):
    success: Optional[bool] = True
    message: Optional[str] = "Request completed successfully"
    data: Optional[Any] = None

    @model_validator(mode="after")
    def populate_standard_data(self):
        if self.data is None:
            try:
                self.data = self.model_dump(exclude={"success", "message", "data"}, mode="json")
            except Exception:
                try:
                    self.data = {
                        k: str(getattr(self, k)) if isinstance(getattr(self, k), uuid.UUID) else getattr(self, k)
                        for k in self.__class__.model_fields.keys()
                        if k not in ("success", "message", "data")
                    }
                except Exception:
                    pass
        return self
