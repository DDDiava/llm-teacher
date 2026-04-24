from fastapi import APIRouter

from app.api.response import success_response
from app.schemas.teaching import TeachingModeUpdateRequest
from app.services.teaching_state_service import get_teaching_state, update_teaching_mode

router = APIRouter()


@router.get("/teaching-state")
def teaching_state() -> dict:
    return success_response(get_teaching_state().model_dump(mode="json", by_alias=True))


@router.post("/teaching-state/mode")
def set_teaching_mode(payload: TeachingModeUpdateRequest) -> dict:
    return success_response(update_teaching_mode(payload.mode).model_dump(mode="json", by_alias=True))
