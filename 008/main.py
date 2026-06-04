import os
import json
import random
import re
from typing import Dict, Any, List, Optional, Tuple
from contextlib import asynccontextmanager
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
import uvicorn
from config import get_config

config = get_config()


class TableToTextRequest(BaseModel):
    row_context: Dict[str, Any]
    column_name: str
    cell_value: Any
    enable_reasoning: bool = True
    reasoning_type: Optional[str] = None
    schema_name: Optional[str] = None
    enable_hallucination_check: bool = True


class HallucinationCheck(BaseModel):
    has_hallucination: bool
    forbidden_columns_found: List[str]
    allowed_columns: List[str]
    corrected_text: Optional[str] = None


class TableToTextResponse(BaseModel):
    input_data: Dict[str, Any]
    generated_text: str
    reasoning_steps: Optional[str] = None
    conclusion: Optional[str] = None
    inference_time: Optional[float] = None
    hallucination_check: Optional[HallucinationCheck] = None


class BatchRequest(BaseModel):
    requests: List[TableToTextRequest]


class BatchResponse(BaseModel):
    results: List[TableToTextResponse]


class ReasoningTypeResponse(BaseModel):
    types: List[str]
    descriptions: Dict[str, str]


llm_engine = None
SCHEMA_METADATA = {}

REASONING_TYPES = {
    "growth_rate": "增长率计算：计算同比/环比增长率",
    "proportion": "占比计算：计算部分占总体的比例",
    "ranking": "排名分析：分析排名和百分位",
    "difference": "差值计算：计算两个数值的差异",
    "average": "平均值计算：计算多个数值的平均值",
    "ratio": "比例计算：计算两个数值的比例",
    "percentage": "百分比计算：计算百分比指标"
}


def load_schema_metadata():
    global SCHEMA_METADATA
    metadata_path = os.path.join(config.data.output_dir, "schema_metadata.json")
    if os.path.exists(metadata_path):
        with open(metadata_path, "r", encoding="utf-8") as f:
            SCHEMA_METADATA = json.load(f)
    return SCHEMA_METADATA


def load_vllm_engine():
    from vllm import LLM, SamplingParams
    
    print("正在加载vLLM引擎...")
    
    llm = LLM(
        model=config.inference.vllm_model,
        tensor_parallel_size=config.inference.tensor_parallel_size,
        trust_remote_code=True,
        enable_lora=True,
        max_lora_rank=64,
        gpu_memory_utilization=0.9
    )
    
    lora_path = config.inference.model_path
    if os.path.exists(lora_path):
        print(f"加载LoRA权重: {lora_path}")
    
    return llm


def format_prompt(row_context: Dict, column_name: str, cell_value: Any, 
                  enable_reasoning: bool = True, reasoning_type: Optional[str] = None,
                  schema_name: Optional[str] = None, schema_columns: Optional[List[str]] = None) -> str:
    
    context_str = "，".join([f"{k}：{v}" for k, v in row_context.items()])
    
    schema_info = ""
    if schema_name and schema_columns:
        schema_info = f"""【Schema信息】
表格名称：{schema_name}
表格列名：{', '.join(schema_columns)}

重要提示：请仅使用上述列名进行描述，不要提及任何其他表格的列名。
"""
    
    if enable_reasoning:
        reasoning_hint = ""
        if reasoning_type and reasoning_type in REASONING_TYPES:
            reasoning_hint = f"\n推理类型：{REASONING_TYPES[reasoning_type]}"
        
        return f"""<|begin_of_thought|>{schema_info}请根据以下表格行数据进行数值推理，计算相关指标并用自然语言描述。
请先给出推理步骤，再给出结论。{reasoning_hint}

行上下文：{context_str}
目标列：{column_name}
单元格值：{cell_value}

请按照以下格式输出：
【推理步骤】
1. ...
2. ...
3. ...

【结论】...<|end_of_thought|>"""
    else:
        return f"""<|begin_of_thought|>{schema_info}请根据以下表格行数据，用自然语言描述"{column_name}"这一列的信息。
行上下文：{context_str}
目标列：{column_name}
单元格值：{cell_value}
请输出流畅的中文描述：<|end_of_thought|>"""


def parse_reasoning_output(text: str) -> Tuple[Optional[str], Optional[str]]:
    steps = None
    conclusion = None
    
    if "【推理步骤】" in text and "【结论】" in text:
        parts = text.split("【结论】")
        steps_part = parts[0].replace("【推理步骤】", "").strip()
        conclusion = parts[1].strip()
        steps = steps_part
    else:
        conclusion = text
    
    return steps, conclusion


def check_hallucination(text: str, schema_name: Optional[str]) -> HallucinationCheck:
    if not schema_name or schema_name not in SCHEMA_METADATA:
        return HallucinationCheck(
            has_hallucination=False,
            forbidden_columns_found=[],
            allowed_columns=[]
        )
    
    metadata = SCHEMA_METADATA[schema_name]
    allowed_columns = metadata["columns"]
    forbidden_columns = metadata.get("forbidden_columns", [])
    
    found_forbidden = []
    for col in forbidden_columns:
        if col in text:
            found_forbidden.append(col)
    
    has_hallucination = len(found_forbidden) > 0
    corrected_text = None
    
    if has_hallucination:
        corrected_text = text
        for col in found_forbidden:
            if col == "薪资" and schema_name != "员工信息表":
                if schema_name == "销售数据表":
                    corrected_text = corrected_text.replace(col, "销售额")
                elif schema_name == "财务数据表":
                    corrected_text = corrected_text.replace(col, "成本")
            elif col == "销售额" and schema_name != "销售数据表":
                corrected_text = corrected_text.replace(col, "营收")
            elif col == "科目" and schema_name != "学生成绩表":
                corrected_text = corrected_text.replace(col, "类别")
            elif col == "品牌" and schema_name != "产品库存表":
                corrected_text = corrected_text.replace(col, "名称")
            elif col == "城市" and schema_name != "天气信息表":
                corrected_text = corrected_text.replace(col, "地区")
            elif col == "净利润" and schema_name != "财务数据表":
                corrected_text = corrected_text.replace(col, "收益")
    
    return HallucinationCheck(
        has_hallucination=has_hallucination,
        forbidden_columns_found=found_forbidden,
        allowed_columns=allowed_columns,
        corrected_text=corrected_text
    )


def correct_hallucination(text: str, schema_name: str) -> str:
    if schema_name not in SCHEMA_METADATA:
        return text
    
    metadata = SCHEMA_METADATA[schema_name]
    forbidden_columns = metadata.get("forbidden_columns", [])
    allowed_columns = metadata["columns"]
    
    corrected = text
    
    corrections = {
        "薪资": allowed_columns[0] if len(allowed_columns) > 0 else "数值",
        "销售额": allowed_columns[2] if len(allowed_columns) > 2 else "数值",
        "科目": allowed_columns[2] if len(allowed_columns) > 2 else "类别",
        "品牌": allowed_columns[1] if len(allowed_columns) > 1 else "名称",
        "城市": allowed_columns[0] if len(allowed_columns) > 0 else "地区",
        "净利润": allowed_columns[3] if len(allowed_columns) > 3 else "收益"
    }
    
    for forbidden, replacement in corrections.items():
        if forbidden in forbidden_columns:
            corrected = corrected.replace(forbidden, replacement)
    
    return corrected


def mock_numerical_reasoning(row_context: Dict, column_name: str, cell_value: Any, 
                             reasoning_type: Optional[str] = None, schema_name: Optional[str] = None) -> str:
    if reasoning_type is None:
        reasoning_type = random.choice(list(REASONING_TYPES.keys()))
    
    if reasoning_type == "growth_rate":
        keys = list(row_context.keys())
        if "去年同期销售额" in row_context and "销售额" in row_context:
            current = row_context["销售额"]
            previous = row_context["去年同期销售额"]
            if previous == 0:
                rate = 100.0
            else:
                rate = round(((current - previous) / previous) * 100, 1)
            return f"""【推理步骤】
1. 获取数据：当前值={current}，上期值={previous}
2. 计算增长率：(当前值-上期值)/上期值 × 100%
3. 代入公式：({current}-{previous})/{previous} × 100% = {rate}%

【结论】销售额同比{rate > 0 and '增长' or '下降'}{abs(rate)}%"""

    elif reasoning_type == "proportion":
        if "团队总销售额" in row_context and "销售额" in row_context:
            part = row_context["销售额"]
            total = row_context["团队总销售额"]
            if total == 0:
                proportion = 0.0
            else:
                proportion = round((part / total) * 100, 1)
            return f"""【推理步骤】
1. 获取数据：个人销售额={part}，团队总销售额={total}
2. 计算占比：个人销售额/团队总销售额 × 100%
3. 代入公式：{part}/{total} × 100% = {proportion}%

【结论】个人销售额占团队总销售额的{proportion}%"""

    elif reasoning_type == "difference":
        if "目标销售额" in row_context and "销售额" in row_context:
            actual = row_context["销售额"]
            target = row_context["目标销售额"]
            diff = round(actual - target, 1)
            return f"""【推理步骤】
1. 获取数据：实际={actual}，目标={target}
2. 计算差值：实际 - 目标
3. 代入公式：{actual} - {target} = {diff}

【结论】实际销售额比目标{diff > 0 and '高' or '低'}{abs(diff)}万元"""

    elif reasoning_type == "average":
        if "最高温度" in row_context and "最低温度" in row_context:
            high = row_context["最高温度"]
            low = row_context["最低温度"]
            avg = round((high + low) / 2, 1)
            return f"""【推理步骤】
1. 获取数据：最高温={high}℃，最低温={low}℃
2. 计算平均温度：(最高温+最低温)/2
3. 代入公式：({high}+{low})/2 = {avg}℃

【结论】平均气温约为{avg}℃"""

    elif reasoning_type == "percentage":
        if "满分" in row_context and "分数" in row_context:
            score = row_context["分数"]
            full = row_context["满分"]
            rate = round(score / full * 100, 1)
            return f"""【推理步骤】
1. 获取数据：得分={score}分，满分={full}分
2. 计算得分率：得分/满分 × 100%
3. 代入公式：{score}/{full} × 100% = {rate}%

【结论】得分率为{rate}%"""

    elif reasoning_type == "ratio":
        if "单价" in row_context and "月销量" in row_context:
            price = row_context["单价"]
            sales = row_context["月销量"]
            revenue = price * sales
            return f"""【推理步骤】
1. 获取数据：单价={price}元，月销量={sales}件
2. 计算月营收：单价 × 月销量
3. 代入公式：{price} × {sales} = {revenue}元

【结论】月营收约为{revenue}元"""

    elif reasoning_type == "ranking":
        if "排名" in row_context and "班级人数" in row_context:
            rank = row_context["排名"]
            total = row_context["班级人数"]
            percentile = round((1 - rank / total) * 100, 1)
            return f"""【推理步骤】
1. 获取数据：排名={rank}，总人数={total}
2. 计算百分位：(1-排名/总人数) × 100%
3. 代入公式：(1-{rank}/{total}) × 100% = {percentile}%

【结论】排名第{rank}，超过{percentile}%的同学"""

    return f"""【推理步骤】
1. 获取数据：{column_name} = {cell_value}
2. 分析上下文信息
3. 整理自然语言描述

【结论】{column_name}为{cell_value}"""


@asynccontextmanager
async def lifespan(app: FastAPI):
    global llm_engine
    load_schema_metadata()
    print(f"加载Schema元数据: {len(SCHEMA_METADATA)} 个schema")
    try:
        llm_engine = load_vllm_engine()
    except Exception as e:
        print(f"vLLM引擎加载失败，将使用mock模式: {e}")
        llm_engine = None
    yield
    llm_engine = None


app = FastAPI(
    title="Table-to-Text API",
    description="基于LoRA微调的表格数据转自然语言系统（支持数值推理+反幻觉）",
    version="2.1.0",
    lifespan=lifespan
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


def mock_inference(prompt: str, enable_reasoning: bool = False, 
                   row_context: Dict = None, column_name: str = None, 
                   cell_value: Any = None, reasoning_type: Optional[str] = None,
                   schema_name: Optional[str] = None) -> str:
    if enable_reasoning and row_context:
        return mock_numerical_reasoning(
            row_context, column_name, cell_value, 
            reasoning_type, schema_name
        )
    else:
        return f"表格单元格{column_name}的值为{cell_value}。"


@app.post("/api/generate", response_model=TableToTextResponse)
async def generate_text(request: TableToTextRequest):
    try:
        import time
        start_time = time.time()
        
        schema_name = request.schema_name
        schema_columns = None
        if schema_name and schema_name in SCHEMA_METADATA:
            schema_columns = SCHEMA_METADATA[schema_name]["columns"]
        
        prompt = format_prompt(
            request.row_context,
            request.column_name,
            request.cell_value,
            request.enable_reasoning,
            request.reasoning_type,
            schema_name,
            schema_columns
        )
        
        if llm_engine is not None:
            from vllm import SamplingParams
            
            sampling_params = SamplingParams(
                temperature=config.inference.temperature,
                top_p=config.inference.top_p,
                max_tokens=config.inference.max_new_tokens,
                stop=["<|end_of_text|>"]
            )
            
            outputs = llm_engine.generate(
                prompts=[prompt],
                sampling_params=sampling_params
            )
            
            generated_text = outputs[0].outputs[0].text.strip()
        else:
            generated_text = mock_inference(
                prompt, 
                request.enable_reasoning,
                request.row_context,
                request.column_name,
                request.cell_value,
                request.reasoning_type,
                request.schema_name
            )
        
        reasoning_steps, conclusion = parse_reasoning_output(generated_text)
        
        hallucination_check = None
        if request.enable_hallucination_check and schema_name:
            hallucination_check = check_hallucination(generated_text, schema_name)
            
            if hallucination_check.has_hallucination and hallucination_check.corrected_text:
                generated_text = hallucination_check.corrected_text
                reasoning_steps, conclusion = parse_reasoning_output(generated_text)
        
        inference_time = time.time() - start_time
        
        return TableToTextResponse(
            input_data={
                "row_context": request.row_context,
                "column_name": request.column_name,
                "cell_value": request.cell_value,
                "enable_reasoning": request.enable_reasoning,
                "reasoning_type": request.reasoning_type,
                "schema_name": request.schema_name
            },
            generated_text=generated_text,
            reasoning_steps=reasoning_steps,
            conclusion=conclusion,
            inference_time=round(inference_time, 3),
            hallucination_check=hallucination_check
        )
        
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))


@app.post("/api/generate_batch", response_model=BatchResponse)
async def generate_text_batch(request: BatchRequest):
    results = []
    for req in request.requests:
        try:
            response = await generate_text(req)
            results.append(response)
        except Exception as e:
            results.append(TableToTextResponse(
                input_data={
                    "row_context": req.row_context,
                    "column_name": req.column_name,
                    "cell_value": req.cell_value,
                    "enable_reasoning": req.enable_reasoning,
                    "reasoning_type": req.reasoning_type,
                    "schema_name": req.schema_name
                },
                generated_text=f"Error: {str(e)}"
            ))
    
    return BatchResponse(results=results)


@app.get("/api/health")
async def health_check():
    return {
        "status": "healthy",
        "model_loaded": llm_engine is not None,
        "version": "2.1.0",
        "features": ["table_to_text", "numerical_reasoning", "anti_hallucination"],
        "schema_count": len(SCHEMA_METADATA)
    }


@app.get("/api/reasoning_types", response_model=ReasoningTypeResponse)
async def get_reasoning_types():
    return ReasoningTypeResponse(
        types=list(REASONING_TYPES.keys()),
        descriptions=REASONING_TYPES
    )


@app.get("/api/schema_metadata")
async def get_schema_metadata():
    return SCHEMA_METADATA


@app.get("/api/schemas")
async def get_schemas():
    schema_files = [
        f for f in os.listdir(config.data.output_dir)
        if f.startswith("schema_") and f.endswith(".json")
    ]
    
    schemas = []
    for schema_file in sorted(schema_files):
        with open(os.path.join(config.data.output_dir, schema_file), "r", encoding="utf-8") as f:
            schemas.append(json.load(f))
    
    return {"schemas": schemas}


if __name__ == "__main__":
    uvicorn.run(
        "main:app",
        host=config.api.host,
        port=config.api.port,
        reload=True
    )
