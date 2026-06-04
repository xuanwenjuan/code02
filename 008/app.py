import streamlit as st
import requests
import json
import pandas as pd
from typing import Dict, Any


API_URL = "http://localhost:8000"


def get_schemas():
    try:
        response = requests.get(f"{API_URL}/api/schemas")
        if response.status_code == 200:
            return response.json()["schemas"]
    except:
        pass
    return None


def get_schema_metadata():
    try:
        response = requests.get(f"{API_URL}/api/schema_metadata")
        if response.status_code == 200:
            return response.json()
    except:
        pass
    return None


def get_reasoning_types():
    try:
        response = requests.get(f"{API_URL}/api/reasoning_types")
        if response.status_code == 200:
            return response.json()
    except:
        pass
    return {
        "types": ["growth_rate", "proportion", "ranking", "difference", "average", "ratio", "percentage"],
        "descriptions": {
            "growth_rate": "增长率计算",
            "proportion": "占比计算",
            "ranking": "排名分析",
            "difference": "差值计算",
            "average": "平均值计算",
            "ratio": "比例计算",
            "percentage": "百分比计算"
        }
    }


def generate_text(row_context: Dict[str, Any], column_name: str, cell_value: Any,
                  enable_reasoning: bool = True, reasoning_type: str = None,
                  schema_name: str = None, enable_hallucination_check: bool = True):
    try:
        response = requests.post(
            f"{API_URL}/api/generate",
            json={
                "row_context": row_context,
                "column_name": column_name,
                "cell_value": cell_value,
                "enable_reasoning": enable_reasoning,
                "reasoning_type": reasoning_type,
                "schema_name": schema_name,
                "enable_hallucination_check": enable_hallucination_check
            }
        )
        if response.status_code == 200:
            return response.json()
    except Exception as e:
        st.error(f"API调用失败: {str(e)}")
    return None


def check_health():
    try:
        response = requests.get(f"{API_URL}/api/health")
        if response.status_code == 200:
            return response.json()
    except:
        pass
    return None


def main():
    st.set_page_config(
        page_title="表格转自然语言系统",
        page_icon="📊",
        layout="wide"
    )

    st.title("📊 基于LoRA微调的表格数据转自然语言系统")
    st.markdown("---")

    health = check_health()
    col1, col2 = st.columns([3, 1])
    
    with col2:
        if health:
            if health.get("model_loaded"):
                st.success("✅ vLLM引擎已加载")
            else:
                st.warning("⚠️ Mock模式运行")
            st.caption(f"版本: {health.get('version', '1.0.0')}")
            if "anti_hallucination" in health.get("features", []):
                st.caption("🛡️ 反幻觉检测已启用")
        else:
            st.error("❌ API服务未连接")

    st.sidebar.title("📋 导航")
    page = st.sidebar.radio("选择功能", [
        "数值推理生成", 
        "单条生成", 
        "批量处理",
        "反幻觉检测",
        "系统说明"
    ])

    schema_metadata = get_schema_metadata()

    if page == "数值推理生成":
        st.header("🔢 数值推理生成")
        st.markdown("选择推理类型，输入表格数据，系统将自动计算并生成带推理步骤的描述。")
        
        reasoning_info = get_reasoning_types()
        reasoning_types = reasoning_info["types"]
        reasoning_descs = reasoning_info["descriptions"]
        
        col_type, col_desc = st.columns([1, 2])
        with col_type:
            selected_reasoning = st.selectbox(
                "选择推理类型",
                reasoning_types,
                format_func=lambda x: f"{x} - {reasoning_descs.get(x, '')}"
            )
        with col_desc:
            st.info(reasoning_descs.get(selected_reasoning, ""))
        
        col_reasoning, col_hallucination = st.columns(2)
        with col_reasoning:
            enable_reasoning = st.checkbox("启用数值推理", value=True)
        with col_hallucination:
            enable_hallucination = st.checkbox("启用反幻觉检测", value=True)
        
        schemas = get_schemas()
        if schemas:
            schema_names = [s["name"] for s in schemas]
            selected_schema = st.selectbox("选择表格Schema", schema_names, key="numeric_schema")
            
            schema = next(s for s in schemas if s["name"] == selected_schema)
            columns = schema["columns"]
            
            if schema_metadata and selected_schema in schema_metadata:
                meta = schema_metadata[selected_schema]
                with st.expander(f"📋 Schema信息: {selected_schema}"):
                    st.markdown(f"**描述**: {meta.get('description', '')}")
                    st.markdown(f"**允许列名**: {', '.join(meta.get('columns', []))}")
                    if meta.get("forbidden_columns"):
                        st.markdown(f"**禁止列名**(将被自动修正): {', '.join(meta.get('forbidden_columns', []))}")
            
            st.subheader("输入行数据")
            
            row_context = {}
            col_inputs = st.columns(3)
            
            for i, col_name in enumerate(columns):
                with col_inputs[i % 3]:
                    if col_name in ["年份", "销售额", "去年同期销售额", "团队总销售额", "目标销售额",
                                   "入职年限", "薪资", "部门平均薪资", "部门人数",
                                   "库存数量", "单价", "月销量", "上月销量", "总库存价值", "总销量",
                                   "分数", "排名", "班级人数", "平均分", "满分",
                                   "最高温度", "最低温度", "历史同期最高", "历史同期最低",
                                   "营收", "净利润", "成本", "总营收", "员工人数"]:
                        value = st.number_input(col_name, value=0)
                    elif col_name in ["同比增长率"]:
                        value = st.number_input(col_name, value=0.0, step=0.1)
                    elif col_name == "日期":
                        value = st.date_input(col_name).strftime("%Y-%m-%d")
                    else:
                        value = st.text_input(col_name, "")
                    row_context[col_name] = value
            
            st.subheader("选择目标列")
            target_column = st.selectbox("要描述的列", columns)
            cell_value = row_context.get(target_column, "")
            
            if st.button("✨ 生成带推理步骤的描述", type="primary"):
                if cell_value == "" or (isinstance(cell_value, str) and cell_value.strip() == ""):
                    st.warning("请确保目标列有值")
                else:
                    with st.spinner("正在生成..."):
                        result = generate_text(
                            row_context, 
                            target_column, 
                            cell_value,
                            enable_reasoning,
                            selected_reasoning if enable_reasoning else None,
                            selected_schema,
                            enable_hallucination
                        )
                    
                    if result:
                        if result.get("hallucination_check"):
                            hc = result["hallucination_check"]
                            if hc["has_hallucination"]:
                                st.error(f"⚠️ 检测到幻觉！违规列名: {', '.join(hc['forbidden_columns_found'])}")
                                if hc.get("corrected_text"):
                                    st.info("已自动修正违规列名")
                            else:
                                st.success("✅ 无幻觉检测")
                        
                        st.success("生成完成！")
                        
                        col_steps, col_conclusion = st.columns(2)
                        
                        with col_steps:
                            st.subheader("📝 推理步骤")
                            if result.get("reasoning_steps"):
                                st.code(result["reasoning_steps"], language=None)
                            else:
                                st.info("无推理步骤")
                        
                        with col_conclusion:
                            st.subheader("🎯 结论")
                            if result.get("conclusion"):
                                st.success(result["conclusion"])
                            else:
                                st.info(result["generated_text"])
                        
                        if result.get("inference_time"):
                            st.caption(f"推理时间: {result['inference_time']}秒")
                        
                        with st.expander("查看完整输出和输入详情"):
                            st.subheader("完整输出")
                            st.text(result["generated_text"])
                            st.subheader("输入数据")
                            st.json(result["input_data"])
        else:
            st.info("请先运行 `python generate_data.py` 生成数据，然后启动后端服务")

    elif page == "单条生成":
        st.header("🔤 单条数据生成")
        st.markdown("基础模式：直接生成自然语言描述，不包含推理步骤。")
        
        col_hallucination, _ = st.columns(2)
        with col_hallucination:
            enable_hallucination = st.checkbox("启用反幻觉检测", value=True, key="single_hallucination")
        
        schemas = get_schemas()
        if schemas:
            schema_names = [s["name"] for s in schemas]
            selected_schema = st.selectbox("选择表格Schema", schema_names, key="single_schema_select")
            
            schema = next(s for s in schemas if s["name"] == selected_schema)
            columns = schema["columns"]
            
            if schema_metadata and selected_schema in schema_metadata:
                meta = schema_metadata[selected_schema]
                with st.expander(f"📋 Schema信息"):
                    st.markdown(f"**允许列名**: {', '.join(meta.get('columns', []))}")
                    if meta.get("forbidden_columns"):
                        st.markdown(f"**禁止列名**: {', '.join(meta.get('forbidden_columns', []))}")
            
            st.subheader("输入行数据")
            
            row_context = {}
            col_inputs = st.columns(3)
            
            for i, col_name in enumerate(columns):
                with col_inputs[i % 3]:
                    if col_name in ["年份", "销售额", "去年同期销售额", "团队总销售额", "目标销售额",
                                   "入职年限", "薪资", "部门平均薪资", "部门人数",
                                   "库存数量", "单价", "月销量", "上月销量", "总库存价值", "总销量",
                                   "分数", "排名", "班级人数", "平均分", "满分",
                                   "最高温度", "最低温度", "历史同期最高", "历史同期最低",
                                   "营收", "净利润", "成本", "总营收", "员工人数"]:
                        value = st.number_input(col_name, value=0, key=f"single_{col_name}")
                    elif col_name in ["同比增长率"]:
                        value = st.number_input(col_name, value=0.0, step=0.1, key=f"single_{col_name}")
                    elif col_name == "日期":
                        value = st.date_input(col_name, key=f"single_{col_name}").strftime("%Y-%m-%d")
                    else:
                        value = st.text_input(col_name, "", key=f"single_{col_name}")
                    row_context[col_name] = value
            
            st.subheader("选择目标列")
            target_column = st.selectbox("要描述的列", columns, key="single_target")
            cell_value = row_context.get(target_column, "")
            
            if st.button("✨ 生成自然语言描述", type="primary", key="single_generate"):
                if cell_value == "" or (isinstance(cell_value, str) and cell_value.strip() == ""):
                    st.warning("请确保目标列有值")
                else:
                    with st.spinner("正在生成..."):
                        result = generate_text(
                            row_context, 
                            target_column, 
                            cell_value,
                            enable_reasoning=False,
                            schema_name=selected_schema,
                            enable_hallucination_check=enable_hallucination
                        )
                    
                    if result:
                        if result.get("hallucination_check"):
                            hc = result["hallucination_check"]
                            if hc["has_hallucination"]:
                                st.error(f"⚠️ 检测到幻觉！违规列名: {', '.join(hc['forbidden_columns_found'])}")
                        
                        st.success("生成完成！")
                        
                        st.subheader("📝 生成结果")
                        st.info(result["generated_text"])
                        
                        if result.get("inference_time"):
                            st.caption(f"推理时间: {result['inference_time']}秒")
                        
                        with st.expander("查看输入详情"):
                            st.json(result["input_data"])
        else:
            st.info("请先运行 `python generate_data.py` 生成数据，然后启动后端服务")

    elif page == "批量处理":
        st.header("📦 批量数据处理")
        
        uploaded_file = st.file_uploader("上传CSV或Excel文件", type=["csv", "xlsx"])
        
        col_reasoning, col_hallucination = st.columns(2)
        with col_reasoning:
            enable_reasoning = st.checkbox("启用数值推理", value=True, key="batch_reasoning")
        with col_hallucination:
            enable_hallucination = st.checkbox("启用反幻觉检测", value=True, key="batch_hallucination")
        
        schemas = get_schemas()
        if schemas:
            schema_names = [s["name"] for s in schemas]
            selected_schema = st.selectbox("选择表格Schema", schema_names, key="batch_schema")
        
        if uploaded_file is not None:
            if uploaded_file.name.endswith(".csv"):
                df = pd.read_csv(uploaded_file)
            else:
                df = pd.read_excel(uploaded_file)
            
            st.subheader("数据预览")
            st.dataframe(df.head())
            
            columns = df.columns.tolist()
            target_column = st.selectbox("选择要描述的列", columns, key="batch_target")
            
            if st.button("🚀 批量生成"):
                results = []
                progress_bar = st.progress(0)
                status_text = st.empty()
                
                hallucination_count = 0
                
                for idx, row in df.iterrows():
                    row_context = row.to_dict()
                    cell_value = row[target_column]
                    
                    result = generate_text(
                        row_context, 
                        target_column, 
                        cell_value,
                        enable_reasoning,
                        schema_name=selected_schema if schemas else None,
                        enable_hallucination_check=enable_hallucination
                    )
                    if result:
                        has_hallucination = False
                        if result.get("hallucination_check"):
                            has_hallucination = result["hallucination_check"]["has_hallucination"]
                            if has_hallucination:
                                hallucination_count += 1
                        
                        results.append({
                            "行索引": idx,
                            "目标列": target_column,
                            "单元格值": cell_value,
                            "推理步骤": result.get("reasoning_steps", ""),
                            "结论": result.get("conclusion", result["generated_text"]),
                            "检测到幻觉": "是" if has_hallucination else "否",
                            "违规列名": ", ".join(result["hallucination_check"]["forbidden_columns_found"]) if has_hallucination else "",
                            "完整描述": result["generated_text"]
                        })
                    
                    progress_bar.progress((idx + 1) / len(df))
                    status_text.text(f"处理中: {idx + 1}/{len(df)}，检测到幻觉: {hallucination_count}")
                
                if results:
                    if hallucination_count > 0:
                        st.warning(f"完成！成功生成 {len(results)} 条描述，检测到 {hallucination_count} 条幻觉")
                    else:
                        st.success(f"完成！成功生成 {len(results)} 条描述，无幻觉检测")
                    
                    result_df = pd.DataFrame(results)
                    st.dataframe(result_df)
                    
                    csv = result_df.to_csv(index=False).encode("utf-8")
                    st.download_button(
                        "📥 下载结果",
                        csv,
                        "table_to_text_results.csv",
                        "text/csv"
                    )

    elif page == "反幻觉检测":
        st.header("🛡️ 反幻觉检测")
        st.markdown("测试系统的反幻觉检测能力，输入可能包含其他schema列名的数据，验证系统能否正确识别和修正。")
        
        schemas = get_schemas()
        if schemas and schema_metadata:
            schema_names = list(schema_metadata.keys())
            selected_schema = st.selectbox("选择当前Schema", schema_names, key="hallucination_schema")
            
            meta = schema_metadata[selected_schema]
            allowed_cols = meta["columns"]
            forbidden_cols = meta.get("forbidden_columns", [])
            
            col1, col2 = st.columns(2)
            with col1:
                st.info(f"✅ **允许列名**\n{', '.join(allowed_cols)}")
            with col2:
                st.error(f"❌ **禁止列名**(来自其他Schema)\n{', '.join(forbidden_cols)}")
            
            st.subheader("测试用例生成")
            
            test_forbidden = st.multiselect(
                "选择要插入的禁止列名(模拟模型幻觉)",
                forbidden_cols,
                default=forbidden_cols[:2] if forbidden_cols else []
            )
            
            if st.button("🧪 运行反幻觉测试"):
                test_row = {col: "测试值" for col in allowed_cols[:3]}
                target_col = allowed_cols[0]
                
                with st.spinner("正在测试..."):
                    result = generate_text(
                        test_row,
                        target_col,
                        "测试值",
                        enable_reasoning=False,
                        schema_name=selected_schema,
                        enable_hallucination_check=True
                    )
                
                if result:
                    st.subheader("测试结果")
                    
                    col1, col2, col3 = st.columns(3)
                    with col1:
                        st.metric("是否检测到幻觉", 
                                  "是" if result["hallucination_check"]["has_hallucination"] else "否")
                    with col2:
                        st.metric("违规列名数量", 
                                  len(result["hallucination_check"]["forbidden_columns_found"]))
                    with col3:
                        st.metric("是否自动修正", 
                                  "是" if result["hallucination_check"].get("corrected_text") else "否")
                    
                    if result["hallucination_check"]["forbidden_columns_found"]:
                        st.warning(f"检测到的违规列名: {', '.join(result['hallucination_check']['forbidden_columns_found'])}")
                    
                    with st.expander("查看完整响应"):
                        st.json(result)
        else:
            st.info("请先启动后端服务以加载Schema元数据")

    elif page == "系统说明":
        st.header("📚 系统说明")
        
        st.subheader("🎯 系统概述")
        st.write("""
        本系统是基于LoRA微调的小样本表格数据转自然语言（Table-to-Text）系统，
        **新增反幻觉机制**：从数据、训练、推理三个层面系统性解决schema幻觉问题，
        防止模型把表A的列名错误地用到表B中。
        """)
        
        st.subheader("🏗️ 技术架构")
        col1, col2, col3 = st.columns(3)
        with col1:
            st.info("**后端**\n- PyTorch\n- FastAPI\n- vLLM")
        with col2:
            st.success("**模型**\n- Llama 3 8B\n- LoRA微调\n- 4-bit量化\n- 反幻觉训练")
        with col3:
            st.warning("**前端**\n- Streamlit\n- 交互式界面\n- 幻觉检测可视化")
        
        st.subheader("🛡️ 反幻觉机制（三层防护）")
        
        with st.expander("第一层：数据层面 - Schema感知训练"):
            st.markdown("""
            **1. Schema元数据注入**
            - 每个样本增加schema_id和schema_name标识
            - Prompt中明确列出当前schema的所有列名
            - 明确提示："请仅使用上述列名进行描述"
            
            **2. 反幻觉训练样本**
            - 自动生成30条反幻觉样本
            - 故意用错误的列名提问，教模型识别
            - 模型学会输出："X不属于Y表的列"
            
            **3. 样本权重加权**
            - 反幻觉样本权重 × 3.0
            - Schema验证样本权重 × 2.0
            - 普通样本权重 × 1.0
            """)
        
        with st.expander("第二层：训练层面 - Schema感知损失"):
            st.markdown("""
            **1. 自定义DataCollator**
            - SchemaAwareDataCollator处理样本权重
            - 反幻觉样本获得更高的损失权重
            
            **2. 自定义Trainer**
            - SchemaAwareTrainer重写compute_loss
            - 加权损失函数，重视反幻觉样本
            
            **3. 幻觉评估Hook**
            - 训练前/后自动运行幻觉检测
            - 量化幻觉率改善幅度
            - 保存训练元数据
            """)
        
        with st.expander("第三层：推理层面 - Schema验证和修正"):
            st.markdown("""
            **1. 实时幻觉检测**
            - check_hallucination()函数扫描输出
            - 检测是否包含禁止列名
            
            **2. 自动纠错机制**
            - correct_hallucination()函数自动替换
            - 映射规则：
              - 薪资 → 销售额/成本
              - 销售额 → 营收
              - 科目 → 类别
              - 品牌 → 名称
              - 城市 → 地区
              - 净利润 → 收益
            
            **3. 透明化反馈**
            - 返回hallucination_check对象
            - 前端可视化展示检测结果
            """)
        
        st.subheader("🔢 支持的数值推理类型")
        reasoning_info = get_reasoning_types()
        reasoning_descs = reasoning_info["descriptions"]
        
        for rt, desc in reasoning_descs.items():
            with st.expander(f"📌 {rt} - {desc}"):
                if rt == "growth_rate":
                    st.code("""增长率 = (当前值 - 上期值) / 上期值 × 100%
示例：销售额同比增长 15.3%""")
                elif rt == "proportion":
                    st.code("""占比 = 部分值 / 总体值 × 100%
示例：个人销售额占团队总销售额的 12.5%""")
                elif rt == "ranking":
                    st.code("""百分位 = (1 - 排名/总人数) × 100%
示例：排名第5，超过89%的同学""")
                elif rt == "difference":
                    st.code("""差值 = 值1 - 值2
示例：实际销售额比目标高25万元""")
                elif rt == "average":
                    st.code("""平均值 = 总和 / 数量
示例：平均气温约为18.5℃""")
                elif rt == "ratio":
                    st.code("""比例 = 值1 / 值2
示例：实际与目标的比例为1.25:1""")
                elif rt == "percentage":
                    st.code("""百分比 = 部分 / 总体 × 100%
示例：得分率为92.5%""")
        
        st.subheader("📊 支持的表格Schema")
        if schema_metadata:
            for schema_name, meta in schema_metadata.items():
                with st.expander(f"📋 {schema_name}"):
                    st.write(f"**描述**: {meta.get('description', '')}")
                    st.write(f"**允许列名**: {', '.join(meta.get('columns', []))}")
                    if meta.get("forbidden_columns"):
                        st.write(f"**禁止列名**: {', '.join(meta.get('forbidden_columns', []))}")
        else:
            st.write("请启动后端服务查看Schema列表")
        
        st.subheader("🚀 使用流程")
        st.code("""
        # 1. 安装依赖
        pip install -r requirements.txt
        
        # 2. 生成训练数据（含反幻觉样本）
        python generate_data.py
        
        # 3. (可选) LoRA微调训练（含反幻觉约束）
        python train_lora.py
        
        # 4. 启动后端服务
        python main.py
        
        # 5. 启动前端应用
        streamlit run app.py
        """)
        
        st.subheader("📖 API接口")
        st.markdown("""
        - `POST /api/generate` - 单条生成（支持schema_name和反幻觉检测）
        - `POST /api/generate_batch` - 批量生成
        - `GET /api/health` - 健康检查
        - `GET /api/schemas` - 获取支持的Schema
        - `GET /api/schema_metadata` - 获取Schema元数据（含禁止列名）
        - `GET /api/reasoning_types` - 获取支持的推理类型
        """)
        
        st.subheader("💡 反幻觉效果验证")
        st.markdown("""
        1. 进入"反幻觉检测"页面
        2. 选择一个Schema，查看允许/禁止列名
        3. 选择要模拟的禁止列名
        4. 点击"运行反幻觉测试"
        5. 查看系统是否正确检测并修正幻觉
        """)


if __name__ == "__main__":
    main()
