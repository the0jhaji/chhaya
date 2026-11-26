"""Validated response contracts for simulation advisory."""
from pydantic import BaseModel, ConfigDict, Field


class AdvisoryModel(BaseModel):
    model_config = ConfigDict(extra="ignore")


class Briefing(AdvisoryModel):
    executive_summary: str = ""
    key_observations: list[str] = Field(default_factory=list)
    patterns: list[str] = Field(default_factory=list)
    entity_observations: list[str] = Field(default_factory=list)
    event_summary: str = ""
    metric_interpretation: list[str] = Field(default_factory=list)
    anomalies: list[str] = Field(default_factory=list)
    limitations: list[str] = Field(default_factory=list)
    confidence_interpretation: str = ""
    key_considerations: list[str] = Field(default_factory=list)
    further_investigation: list[str] = Field(default_factory=list)


class QuestionRequest(AdvisoryModel):
    question: str = Field(min_length=1, max_length=1000)


class QuestionAnswer(AdvisoryModel):
    answer: str = Field(min_length=1)
    grounded: bool = True

