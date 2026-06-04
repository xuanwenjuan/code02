import os
from dataclasses import dataclass, field
from typing import List, Optional


@dataclass
class DataConfig:
    output_dir: str = "data"
    num_schemas: int = 5
    samples_per_schema: int = 200
    train_ratio: float = 0.8
    val_ratio: float = 0.1
    test_ratio: float = 0.1


@dataclass
class ModelConfig:
    model_name: str = "meta-llama/Meta-Llama-3-8B-Instruct"
    max_seq_length: int = 512
    load_in_4bit: bool = True
    lora_r: int = 8
    lora_alpha: int = 16
    lora_dropout: float = 0.05
    lora_target_modules: List[str] = field(
        default_factory=lambda: ["q_proj", "v_proj"]
    )


@dataclass
class TrainingConfig:
    output_dir: str = "output/lora_llama3_table2text"
    num_train_epochs: int = 3
    per_device_train_batch_size: int = 4
    per_device_eval_batch_size: int = 4
    gradient_accumulation_steps: int = 4
    learning_rate: float = 2e-4
    warmup_steps: int = 10
    logging_steps: int = 10
    save_steps: int = 100
    evaluation_strategy: str = "steps"
    eval_steps: int = 50
    fp16: bool = True


@dataclass
class InferenceConfig:
    model_path: str = "output/lora_llama3_table2text"
    vllm_model: str = "meta-llama/Meta-Llama-3-8B-Instruct"
    max_new_tokens: int = 128
    temperature: float = 0.7
    top_p: float = 0.95
    tensor_parallel_size: int = 1


@dataclass
class APIConfig:
    host: str = "0.0.0.0"
    port: int = 8000
    docs_url: str = "/docs"


@dataclass
class Config:
    data: DataConfig = field(default_factory=DataConfig)
    model: ModelConfig = field(default_factory=ModelConfig)
    training: TrainingConfig = field(default_factory=TrainingConfig)
    inference: InferenceConfig = field(default_factory=InferenceConfig)
    api: APIConfig = field(default_factory=APIConfig)


def get_config() -> Config:
    return Config()
