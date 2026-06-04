import os
import json
import torch
import torch.nn as nn
from typing import Dict, List, Optional, Any
from datasets import load_dataset, Dataset
from transformers import (
    AutoModelForCausalLM,
    AutoTokenizer,
    BitsAndBytesConfig,
    TrainingArguments,
    DataCollatorForLanguageModeling,
    PreTrainedTokenizer
)
from peft import LoraConfig, PeftModel, get_peft_model
from trl import SFTTrainer
from config import get_config
import warnings
warnings.filterwarnings("ignore")

config = get_config()


SCHEMA_METADATA = {}


def load_schema_metadata():
    global SCHEMA_METADATA
    metadata_path = os.path.join(config.data.output_dir, "schema_metadata.json")
    if os.path.exists(metadata_path):
        with open(metadata_path, "r", encoding="utf-8") as f:
            SCHEMA_METADATA = json.load(f)
        print(f"加载Schema元数据: {len(SCHEMA_METADATA)} 个schema")
    return SCHEMA_METADATA


def get_schema_columns(schema_name: str) -> List[str]:
    if schema_name in SCHEMA_METADATA:
        return SCHEMA_METADATA[schema_name]["columns"]
    return []


def get_all_schema_columns() -> Dict[str, List[str]]:
    return {name: meta["columns"] for name, meta in SCHEMA_METADATA.items()}


def compute_anti_hallucination_weight(example: Dict) -> float:
    if example.get("is_anti_hallucination", False):
        return 3.0
    if example.get("reasoning_type") == "schema_validation":
        return 2.0
    return 1.0


def load_data():
    train_path = os.path.join(config.data.output_dir, "train.json")
    val_path = os.path.join(config.data.output_dir, "validation.json")
    
    with open(train_path, "r", encoding="utf-8") as f:
        train_data = json.load(f)
    with open(val_path, "r", encoding="utf-8") as f:
        val_data = json.load(f)
    
    def format_example(example):
        weight = compute_anti_hallucination_weight(example)
        return {
            "text": f"{example['prompt']}\n{example['response']}<|end_of_text|>",
            "schema_id": example.get("schema_id", ""),
            "schema_name": example.get("schema_name", ""),
            "is_anti_hallucination": example.get("is_anti_hallucination", False),
            "weight": weight
        }
    
    train_formatted = [format_example(x) for x in train_data]
    val_formatted = [format_example(x) for x in val_data]
    
    train_dataset = Dataset.from_list(train_formatted)
    val_dataset = Dataset.from_list(val_formatted)
    
    return train_dataset, val_dataset


class SchemaAwareDataCollator(DataCollatorForLanguageModeling):
    def __init__(self, tokenizer: PreTrainedTokenizer, mlm: bool = False, **kwargs):
        super().__init__(tokenizer=tokenizer, mlm=mlm, **kwargs)
        
    def __call__(self, examples: List[Dict[str, Any]]) -> Dict[str, Any]:
        texts = [example["text"] for example in examples]
        
        batch = self.tokenizer(
            texts,
            padding=True,
            truncation=True,
            max_length=config.model.max_seq_length,
            return_tensors="pt"
        )
        
        labels = batch["input_ids"].clone()
        if self.tokenizer.pad_token_id is not None:
            labels[labels == self.tokenizer.pad_token_id] = -100
        
        batch["labels"] = labels
        
        if "weight" in examples[0]:
            weights = torch.tensor([example["weight"] for example in examples], dtype=torch.float32)
            batch["weights"] = weights
        
        return batch


class SchemaAwareTrainer(SFTTrainer):
    def compute_loss(self, model, inputs, return_outputs=False):
        weights = inputs.pop("weights", None)
        
        outputs = model(**inputs)
        loss = outputs.loss
        
        if weights is not None:
            weights = weights.to(loss.device)
            if loss.dim() == 0:
                loss = loss * weights.mean()
            else:
                loss = (loss * weights).mean()
        
        return (loss, outputs) if return_outputs else loss


def create_bnb_config():
    return BitsAndBytesConfig(
        load_in_4bit=config.model.load_in_4bit,
        bnb_4bit_use_double_quant=True,
        bnb_4bit_quant_type="nf4",
        bnb_4bit_compute_dtype=torch.bfloat16
    )


def create_lora_config():
    return LoraConfig(
        r=config.model.lora_r,
        lora_alpha=config.model.lora_alpha,
        target_modules=config.model.lora_target_modules,
        lora_dropout=config.model.lora_dropout,
        bias="none",
        task_type="CAUSAL_LM"
    )


def check_hallucination(text: str, schema_name: str) -> Dict[str, Any]:
    if schema_name not in SCHEMA_METADATA:
        return {"has_hallucination": False, "details": "Unknown schema"}
    
    allowed_columns = set(SCHEMA_METADATA[schema_name]["columns"])
    forbidden_columns = set(SCHEMA_METADATA[schema_name].get("forbidden_columns", []))
    
    found_forbidden = []
    for col in forbidden_columns:
        if col in text:
            found_forbidden.append(col)
    
    return {
        "has_hallucination": len(found_forbidden) > 0,
        "forbidden_columns_found": found_forbidden,
        "allowed_columns": list(allowed_columns)
    }


def evaluate_hallucination(model, tokenizer, eval_dataset, max_samples: int = 50):
    print("\n" + "=" * 60)
    print("幻觉检测评估")
    print("=" * 60)
    
    model.eval()
    results = []
    sample_count = 0
    
    for i, example in enumerate(eval_dataset):
        if sample_count >= max_samples:
            break
        
        if example.get("is_anti_hallucination", False):
            continue
        
        schema_name = example.get("schema_name", "")
        if not schema_name:
            continue
        
        prompt = example["text"].split("<|end_of_thought|>")[0] + "<|end_of_thought|>"
        
        inputs = tokenizer(prompt, return_tensors="pt", truncation=True, max_length=256).to(model.device)
        
        with torch.no_grad():
            outputs = model.generate(
                **inputs,
                max_new_tokens=128,
                temperature=0.1,
                do_sample=False,
                pad_token_id=tokenizer.eos_token_id
            )
        
        generated_text = tokenizer.decode(outputs[0][len(inputs["input_ids"][0]):], skip_special_tokens=True)
        
        hallucination_check = check_hallucination(generated_text, schema_name)
        
        results.append({
            "schema_name": schema_name,
            "has_hallucination": hallucination_check["has_hallucination"],
            "forbidden_found": hallucination_check["forbidden_columns_found"],
            "generated_text": generated_text[:100]
        })
        
        sample_count += 1
    
    total = len(results)
    hallucination_count = sum(1 for r in results if r["has_hallucination"])
    hallucination_rate = hallucination_count / total if total > 0 else 0
    
    print(f"\n评估样本数: {total}")
    print(f"幻觉样本数: {hallucination_count}")
    print(f"幻觉率: {hallucination_rate:.2%}")
    
    if hallucination_count > 0:
        print("\n幻觉示例:")
        for r in results:
            if r["has_hallucination"]:
                print(f"  Schema: {r['schema_name']}")
                print(f"  违规列名: {r['forbidden_found']}")
                print(f"  生成文本: {r['generated_text']}...")
                print()
    
    print("=" * 60 + "\n")
    
    return {
        "total_samples": total,
        "hallucination_count": hallucination_count,
        "hallucination_rate": hallucination_rate
    }


def main():
    print("=" * 60)
    print("开始LoRA微调训练（含反幻觉约束）")
    print("=" * 60)
    
    load_schema_metadata()
    
    print("\n1. 加载数据...")
    train_dataset, val_dataset = load_data()
    print(f"训练集大小: {len(train_dataset)}")
    print(f"验证集大小: {len(val_dataset)}")
    
    anti_count_train = sum(1 for x in train_dataset if x.get("is_anti_hallucination", False))
    print(f"训练集中反幻觉样本: {anti_count_train}")
    
    print("\nSchema列名约束:")
    for schema_name, meta in SCHEMA_METADATA.items():
        print(f"  {schema_name}:")
        print(f"    允许列: {', '.join(meta['columns'])}")
        print(f"    禁止列: {', '.join(meta.get('forbidden_columns', []))}")
    
    print("\n2. 加载模型和分词器...")
    tokenizer = AutoTokenizer.from_pretrained(
        config.model.model_name,
        trust_remote_code=True
    )
    tokenizer.pad_token = tokenizer.eos_token
    tokenizer.padding_side = "right"
    
    bnb_config = create_bnb_config()
    
    model = AutoModelForCausalLM.from_pretrained(
        config.model.model_name,
        quantization_config=bnb_config,
        device_map="auto",
        trust_remote_code=True,
        torch_dtype=torch.bfloat16
    )
    model.config.use_cache = False
    model.config.pretraining_tp = 1
    
    print("\n3. 配置LoRA...")
    lora_config = create_lora_config()
    
    print("\n4. 配置训练参数...")
    training_args = TrainingArguments(
        output_dir=config.training.output_dir,
        num_train_epochs=config.training.num_train_epochs,
        per_device_train_batch_size=config.training.per_device_train_batch_size,
        per_device_eval_batch_size=config.training.per_device_eval_batch_size,
        gradient_accumulation_steps=config.training.gradient_accumulation_steps,
        learning_rate=config.training.learning_rate,
        warmup_steps=config.training.warmup_steps,
        logging_steps=config.training.logging_steps,
        save_steps=config.training.save_steps,
        evaluation_strategy=config.training.evaluation_strategy,
        eval_steps=config.training.eval_steps,
        fp16=config.training.fp16,
        logging_dir=os.path.join(config.training.output_dir, "logs"),
        report_to="none",
        optim="paged_adamw_8bit",
        lr_scheduler_type="cosine",
        gradient_checkpointing=True,
        max_grad_norm=0.3
    )
    
    data_collator = SchemaAwareDataCollator(
        tokenizer=tokenizer,
        mlm=False
    )
    
    print("\n5. 初始化Schema感知Trainer...")
    trainer = SchemaAwareTrainer(
        model=model,
        train_dataset=train_dataset,
        eval_dataset=val_dataset,
        peft_config=lora_config,
        dataset_text_field="text",
        max_seq_length=config.model.max_seq_length,
        tokenizer=tokenizer,
        args=training_args,
        packing=False,
        data_collator=data_collator
    )
    
    print("\n6. 预训练幻觉检测评估...")
    pre_eval_results = evaluate_hallucination(model, tokenizer, val_dataset)
    
    print("\n7. 开始训练...")
    trainer.train()
    
    print("\n8. 训练后幻觉检测评估...")
    post_eval_results = evaluate_hallucination(model, tokenizer, val_dataset)
    
    print("\n幻觉改善情况:")
    print(f"  训练前幻觉率: {pre_eval_results['hallucination_rate']:.2%}")
    print(f"  训练后幻觉率: {post_eval_results['hallucination_rate']:.2%}")
    improvement = pre_eval_results['hallucination_rate'] - post_eval_results['hallucination_rate']
    print(f"  改善幅度: {improvement:.2%}")
    
    print("\n9. 保存模型...")
    trainer.model.save_pretrained(config.training.output_dir)
    trainer.tokenizer.save_pretrained(config.training.output_dir)
    
    metadata_to_save = {
        "schema_metadata": SCHEMA_METADATA,
        "pre_training_hallucination_rate": pre_eval_results,
        "post_training_hallucination_rate": post_eval_results,
        "training_args": training_args.to_dict()
    }
    
    with open(os.path.join(config.training.output_dir, "training_metadata.json"), "w", encoding="utf-8") as f:
        json.dump(metadata_to_save, f, ensure_ascii=False, indent=2)
    
    print("\n" + "=" * 60)
    print("训练完成！模型已保存至:", config.training.output_dir)
    print("=" * 60)


if __name__ == "__main__":
    main()
