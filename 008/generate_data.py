import os
import json
import random
from typing import List, Dict, Any, Tuple, Optional
from datetime import datetime, timedelta
from config import get_config


config = get_config()

random.seed(42)


SCHEMA_METADATA = {
    "销售数据表": {
        "id": "sales",
        "description": "公司销售人员业绩统计",
        "columns": ["姓名", "年份", "地区", "销售额", "去年同期销售额", "团队总销售额", "目标销售额"],
        "forbidden_columns": ["薪资", "科目", "品牌", "城市", "净利润"]
    },
    "员工信息表": {
        "id": "employee",
        "description": "公司员工基本信息",
        "columns": ["姓名", "部门", "职位", "入职年限", "薪资", "部门平均薪资", "部门人数"],
        "forbidden_columns": ["销售额", "科目", "品牌", "城市", "净利润"]
    },
    "产品库存表": {
        "id": "product",
        "description": "产品库存和销售数据",
        "columns": ["产品名称", "品牌", "库存数量", "单价", "月销量", "上月销量", "总库存价值", "总销量"],
        "forbidden_columns": ["销售额", "薪资", "科目", "城市", "净利润"]
    },
    "学生成绩表": {
        "id": "student",
        "description": "学生考试成绩统计",
        "columns": ["姓名", "班级", "科目", "分数", "排名", "班级人数", "平均分", "满分"],
        "forbidden_columns": ["销售额", "薪资", "品牌", "城市", "净利润"]
    },
    "天气信息表": {
        "id": "weather",
        "description": "城市天气记录",
        "columns": ["城市", "日期", "天气", "最高温度", "最低温度", "历史同期最高", "历史同期最低"],
        "forbidden_columns": ["销售额", "薪资", "科目", "品牌", "净利润"]
    },
    "财务数据表": {
        "id": "finance",
        "description": "公司季度财务数据",
        "columns": ["公司名称", "季度", "营收", "净利润", "成本", "总营收", "员工人数"],
        "forbidden_columns": ["销售额", "薪资", "科目", "品牌", "城市"]
    }
}


class NumericalReasoningGenerator:
    def __init__(self):
        self.reasoning_types = [
            "growth_rate",
            "proportion",
            "ranking",
            "difference",
            "average",
            "ratio",
            "percentage"
        ]
    
    def generate_growth_rate_reasoning(self, current: float, previous: float, 
                                         item_name: str, time_desc: str) -> Tuple[str, str]:
        if previous == 0:
            rate = 100.0
        else:
            rate = round(((current - previous) / previous) * 100, 1)
        
        steps = f"""【推理步骤】
1. 获取数据：当前值={current}，上期值={previous}
2. 计算增长率：(当前值-上期值)/上期值 × 100%
3. 代入公式：({current}-{previous})/{previous} × 100% = {rate}%"""
        
        if rate > 0:
            conclusion = f"{item_name}{time_desc}同比增长{rate}%"
        elif rate < 0:
            conclusion = f"{item_name}{time_desc}同比下降{abs(rate)}%"
        else:
            conclusion = f"{item_name}{time_desc}同比持平"
        
        return steps, conclusion
    
    def generate_proportion_reasoning(self, part: float, total: float, 
                                       part_name: str, total_name: str) -> Tuple[str, str]:
        if total == 0:
            proportion = 0.0
        else:
            proportion = round((part / total) * 100, 1)
        
        steps = f"""【推理步骤】
1. 获取数据：{part_name}={part}，{total_name}={total}
2. 计算占比：{part_name}/{total_name} × 100%
3. 代入公式：{part}/{total} × 100% = {proportion}%"""
        
        conclusion = f"{part_name}占{total_name}的{proportion}%"
        
        return steps, conclusion
    
    def generate_ranking_reasoning(self, rank: int, total: int, 
                                    item_name: str, category: str) -> Tuple[str, str]:
        percentile = round((1 - rank / total) * 100, 1)
        
        steps = f"""【推理步骤】
1. 获取数据：排名={rank}，总人数={total}
2. 计算百分位：(1-排名/总人数) × 100%
3. 代入公式：(1-{rank}/{total}) × 100% = {percentile}%"""
        
        if rank == 1:
            conclusion = f"{item_name}在{category}中排名第{rank}，位列前{percentile}%"
        else:
            conclusion = f"{item_name}在{category}中排名第{rank}，超过{percentile}%的人"
        
        return steps, conclusion
    
    def generate_difference_reasoning(self, value1: float, value2: float, 
                                       name1: str, name2: str, unit: str = "") -> Tuple[str, str]:
        diff = round(value1 - value2, 1)
        abs_diff = abs(diff)
        
        steps = f"""【推理步骤】
1. 获取数据：{name1}={value1}{unit}，{name2}={value2}{unit}
2. 计算差值：{name1} - {name2}
3. 代入公式：{value1} - {value2} = {diff}{unit}"""
        
        if diff > 0:
            conclusion = f"{name1}比{name2}高{abs_diff}{unit}"
        elif diff < 0:
            conclusion = f"{name1}比{name2}低{abs_diff}{unit}"
        else:
            conclusion = f"{name1}与{name2}相同"
        
        return steps, conclusion
    
    def generate_average_reasoning(self, values: List[float], 
                                    item_name: str) -> Tuple[str, str]:
        avg = round(sum(values) / len(values), 1)
        
        values_str = ", ".join([str(v) for v in values])
        
        steps = f"""【推理步骤】
1. 获取数据：[{values_str}]
2. 计算平均值：总和 / 数量
3. 代入公式：{sum(values)} / {len(values)} = {avg}"""
        
        conclusion = f"{item_name}的平均值为{avg}"
        
        return steps, conclusion
    
    def generate_ratio_reasoning(self, value1: float, value2: float, 
                                  name1: str, name2: str) -> Tuple[str, str]:
        if value2 == 0:
            ratio = 0.0
        else:
            ratio = round(value1 / value2, 2)
        
        steps = f"""【推理步骤】
1. 获取数据：{name1}={value1}，{name2}={value2}
2. 计算比例：{name1} / {name2}
3. 代入公式：{value1} / {value2} = {ratio}"""
        
        conclusion = f"{name1}与{name2}的比例为{ratio}:1"
        
        return steps, conclusion


reasoning_gen = NumericalReasoningGenerator()


def generate_sales_schema() -> Dict[str, Any]:
    names = ["张三", "李四", "王五", "赵六", "钱七", "孙八", "周九", "吴十", "郑十一", "王十二"]
    years = [2021, 2022, 2023, 2024]
    regions = ["华东区", "华南区", "华北区", "西南区", "西北区"]
    
    schema = {
        "name": "销售数据表",
        "schema_id": "sales",
        "description": SCHEMA_METADATA["销售数据表"]["description"],
        "columns": SCHEMA_METADATA["销售数据表"]["columns"],
        "samples": []
    }
    
    for _ in range(config.data.samples_per_schema):
        name = random.choice(names)
        year = random.choice(years)
        region = random.choice(regions)
        current_sales = random.randint(50, 500)
        last_year_sales = random.randint(max(30, int(current_sales * 0.5)), int(current_sales * 1.5))
        team_total = random.randint(int(current_sales * 3), int(current_sales * 10))
        target_sales = random.randint(int(current_sales * 0.8), int(current_sales * 1.3))
        
        row_data = {
            "姓名": name,
            "年份": year,
            "地区": region,
            "销售额": current_sales,
            "去年同期销售额": last_year_sales,
            "团队总销售额": team_total,
            "目标销售额": target_sales
        }
        
        reasoning_type = random.choice([
            "growth_rate", "proportion", "difference", "ratio", "percentage"
        ])
        
        if reasoning_type == "growth_rate":
            steps, conclusion = reasoning_gen.generate_growth_rate_reasoning(
                current_sales, last_year_sales, f"{name}的销售额", f"{year}年"
            )
            target_col = "销售额"
            full_text = f"{steps}\n\n【结论】{conclusion}，今年销售额为{current_sales}万元"
            
        elif reasoning_type == "proportion":
            steps, conclusion = reasoning_gen.generate_proportion_reasoning(
                current_sales, team_total, f"{name}的销售额", f"{region}团队总销售额"
            )
            target_col = "销售额"
            full_text = f"{steps}\n\n【结论】{conclusion}"
            
        elif reasoning_type == "difference":
            steps, conclusion = reasoning_gen.generate_difference_reasoning(
                current_sales, target_sales, "实际销售额", "目标销售额", "万元"
            )
            target_col = "销售额"
            full_text = f"{steps}\n\n【结论】{conclusion}"
            
        elif reasoning_type == "ratio":
            steps, conclusion = reasoning_gen.generate_ratio_reasoning(
                current_sales, target_sales, "实际销售额", "目标销售额"
            )
            target_col = "销售额"
            full_text = f"{steps}\n\n【结论】{conclusion}"
            
        else:
            rate = round(current_sales / target_sales * 100, 1)
            steps = f"""【推理步骤】
1. 获取数据：实际={current_sales}万元，目标={target_sales}万元
2. 计算完成率：实际/目标 × 100%
3. 代入公式：{current_sales}/{target_sales} × 100% = {rate}%"""
            target_col = "销售额"
            full_text = f"{steps}\n\n【结论】{name}销售目标完成率为{rate}%"
        
        schema["samples"].append({
            "schema_name": "销售数据表",
            "schema_id": "sales",
            "row_context": row_data,
            "column_name": target_col,
            "cell_value": row_data[target_col],
            "text_description": full_text,
            "reasoning_type": reasoning_type
        })
    
    return schema


def generate_employee_schema() -> Dict[str, Any]:
    names = ["张三", "李四", "王五", "赵六", "钱七", "孙八", "周九", "吴十"]
    departments = ["技术部", "产品部", "市场部", "人力资源部", "财务部"]
    positions = ["工程师", "经理", "总监", "专员", "主管"]
    dept_avg_salary = {
        "技术部": 25000,
        "产品部": 22000,
        "市场部": 18000,
        "人力资源部": 15000,
        "财务部": 16000
    }
    
    schema = {
        "name": "员工信息表",
        "schema_id": "employee",
        "description": SCHEMA_METADATA["员工信息表"]["description"],
        "columns": SCHEMA_METADATA["员工信息表"]["columns"],
        "samples": []
    }
    
    for _ in range(config.data.samples_per_schema):
        name = random.choice(names)
        dept = random.choice(departments)
        position = random.choice(positions)
        years = random.randint(1, 15)
        dept_avg = dept_avg_salary[dept]
        salary = random.randint(int(dept_avg * 0.7), int(dept_avg * 1.5))
        dept_people = random.randint(5, 50)
        
        row_data = {
            "姓名": name,
            "部门": dept,
            "职位": position,
            "入职年限": years,
            "薪资": salary,
            "部门平均薪资": dept_avg,
            "部门人数": dept_people
        }
        
        reasoning_type = random.choice(["difference", "proportion", "percentage"])
        
        if reasoning_type == "difference":
            steps, conclusion = reasoning_gen.generate_difference_reasoning(
                salary, dept_avg, f"{name}的薪资", f"{dept}平均薪资", "元"
            )
            target_col = "薪资"
            full_text = f"{steps}\n\n【结论】{conclusion}，{name}月薪为{salary}元"
            
        elif reasoning_type == "proportion":
            steps, conclusion = reasoning_gen.generate_proportion_reasoning(
                salary, dept_avg * dept_people, f"{name}的薪资", f"{dept}薪资总额"
            )
            target_col = "薪资"
            full_text = f"{steps}\n\n【结论】{conclusion}"
            
        else:
            rate = round(salary / dept_avg * 100, 1)
            steps = f"""【推理步骤】
1. 获取数据：个人薪资={salary}元，部门平均={dept_avg}元
2. 计算薪资水平：个人薪资/部门平均 × 100%
3. 代入公式：{salary}/{dept_avg} × 100% = {rate}%"""
            target_col = "薪资"
            full_text = f"{steps}\n\n【结论】{name}的薪资水平为部门平均的{rate}%"
        
        schema["samples"].append({
            "schema_name": "员工信息表",
            "schema_id": "employee",
            "row_context": row_data,
            "column_name": target_col,
            "cell_value": row_data[target_col],
            "text_description": full_text,
            "reasoning_type": reasoning_type
        })
    
    return schema


def generate_product_schema() -> Dict[str, Any]:
    products = ["智能手机", "笔记本电脑", "蓝牙耳机", "智能手表", "平板电脑"]
    brands = ["苹果", "华为", "小米", "三星", "OPPO", "vivo"]
    
    schema = {
        "name": "产品库存表",
        "schema_id": "product",
        "description": SCHEMA_METADATA["产品库存表"]["description"],
        "columns": SCHEMA_METADATA["产品库存表"]["columns"],
        "samples": []
    }
    
    for _ in range(config.data.samples_per_schema):
        product = random.choice(products)
        brand = random.choice(brands)
        stock = random.randint(100, 5000)
        price = random.randint(100, 15000)
        sales = random.randint(50, 2000)
        last_month_sales = random.randint(int(sales * 0.5), int(sales * 1.5))
        stock_value = stock * price
        total_sales = random.randint(int(sales * 10), int(sales * 50))
        
        row_data = {
            "产品名称": product,
            "品牌": brand,
            "库存数量": stock,
            "单价": price,
            "月销量": sales,
            "上月销量": last_month_sales,
            "总库存价值": stock_value,
            "总销量": total_sales
        }
        
        reasoning_type = random.choice(["growth_rate", "proportion", "ratio"])
        
        if reasoning_type == "growth_rate":
            steps, conclusion = reasoning_gen.generate_growth_rate_reasoning(
                sales, last_month_sales, f"{brand}{product}销量", "本月"
            )
            target_col = "月销量"
            full_text = f"{steps}\n\n【结论】{conclusion}，本月销量为{sales}台"
            
        elif reasoning_type == "proportion":
            steps, conclusion = reasoning_gen.generate_proportion_reasoning(
                sales, total_sales, f"{brand}{product}月销量", "历史总销量"
            )
            target_col = "月销量"
            full_text = f"{steps}\n\n【结论】{conclusion}"
            
        else:
            turnover_days = round(stock / sales, 1) if sales > 0 else 0
            steps = f"""【推理步骤】
1. 获取数据：库存={stock}件，月销量={sales}件
2. 计算库存周转天数：库存 ÷ 月销量
3. 代入公式：{stock} ÷ {sales} = {turnover_days}个月"""
            target_col = "库存数量"
            full_text = f"{steps}\n\n【结论】{brand}{product}库存周转周期约为{turnover_days}个月"
        
        schema["samples"].append({
            "schema_name": "产品库存表",
            "schema_id": "product",
            "row_context": row_data,
            "column_name": target_col,
            "cell_value": row_data[target_col],
            "text_description": full_text,
            "reasoning_type": reasoning_type
        })
    
    return schema


def generate_student_schema() -> Dict[str, Any]:
    names = ["小明", "小红", "小华", "小丽", "小强", "小芳", "小军", "小玲"]
    subjects = ["语文", "数学", "英语", "物理", "化学"]
    classes = ["高一(1)班", "高一(2)班", "高二(1)班", "高二(2)班", "高三(1)班"]
    class_sizes = [45, 48, 42, 50, 46]
    
    schema = {
        "name": "学生成绩表",
        "schema_id": "student",
        "description": SCHEMA_METADATA["学生成绩表"]["description"],
        "columns": SCHEMA_METADATA["学生成绩表"]["columns"],
        "samples": []
    }
    
    for _ in range(config.data.samples_per_schema):
        name = random.choice(names)
        cls_idx = random.randint(0, len(classes) - 1)
        cls = classes[cls_idx]
        class_size = class_sizes[cls_idx]
        subject = random.choice(subjects)
        score = random.randint(60, 100)
        rank = random.randint(1, class_size)
        avg_score = random.randint(65, 85)
        full_score = 100
        
        row_data = {
            "姓名": name,
            "班级": cls,
            "科目": subject,
            "分数": score,
            "排名": rank,
            "班级人数": class_size,
            "平均分": avg_score,
            "满分": full_score
        }
        
        reasoning_type = random.choice(["ranking", "difference", "proportion", "percentage"])
        
        if reasoning_type == "ranking":
            percentile = round((1 - rank / class_size) * 100, 1)
            steps = f"""【推理步骤】
1. 获取数据：排名={rank}，班级人数={class_size}
2. 计算优秀率：(1-排名/班级人数) × 100%
3. 代入公式：(1-{rank}/{class_size}) × 100% = {percentile}%"""
            target_col = "排名"
            full_text = f"{steps}\n\n【结论】{name}在{cls}{subject}考试中排名第{rank}，超过{percentile}%的同学，分数为{score}分"
            
        elif reasoning_type == "difference":
            steps, conclusion = reasoning_gen.generate_difference_reasoning(
                score, avg_score, f"{name}的分数", "班级平均分", "分"
            )
            target_col = "分数"
            full_text = f"{steps}\n\n【结论】{conclusion}，{name}考了{score}分"
            
        elif reasoning_type == "proportion":
            rate = round(score / full_score * 100, 1)
            steps = f"""【推理步骤】
1. 获取数据：得分={score}分，满分={full_score}分
2. 计算得分率：得分/满分 × 100%
3. 代入公式：{score}/{full_score} × 100% = {rate}%"""
            target_col = "分数"
            full_text = f"{steps}\n\n【结论】{name}在{subject}考试中的得分率为{rate}%"
            
        else:
            score_rate = round(score / avg_score * 100, 1)
            steps = f"""【推理步骤】
1. 获取数据：个人分数={score}分，班级平均={avg_score}分
2. 计算相对水平：个人分数/班级平均 × 100%
3. 代入公式：{score}/{avg_score} × 100% = {score_rate}%"""
            target_col = "分数"
            full_text = f"{steps}\n\n【结论】{name}的{subject}成绩为班级平均水平的{score_rate}%"
        
        schema["samples"].append({
            "schema_name": "学生成绩表",
            "schema_id": "student",
            "row_context": row_data,
            "column_name": target_col,
            "cell_value": row_data[target_col],
            "text_description": full_text,
            "reasoning_type": reasoning_type
        })
    
    return schema


def generate_weather_schema() -> Dict[str, Any]:
    cities = ["北京", "上海", "广州", "深圳", "杭州", "成都", "武汉", "西安"]
    conditions = ["晴天", "多云", "小雨", "阴天", "雷阵雨", "小雪"]
    
    schema = {
        "name": "天气信息表",
        "schema_id": "weather",
        "description": SCHEMA_METADATA["天气信息表"]["description"],
        "columns": SCHEMA_METADATA["天气信息表"]["columns"],
        "samples": []
    }
    
    base_date = datetime(2024, 1, 1)
    
    for _ in range(config.data.samples_per_schema):
        city = random.choice(cities)
        date_offset = random.randint(0, 364)
        date = (base_date + timedelta(days=date_offset)).strftime("%Y-%m-%d")
        condition = random.choice(conditions)
        high_temp = random.randint(0, 40)
        low_temp = high_temp - random.randint(5, 15)
        hist_high = random.randint(max(0, high_temp - 10), high_temp + 10)
        hist_low = random.randint(max(-10, low_temp - 10), min(high_temp, low_temp + 10))
        
        row_data = {
            "城市": city,
            "日期": date,
            "天气": condition,
            "最高温度": high_temp,
            "最低温度": low_temp,
            "历史同期最高": hist_high,
            "历史同期最低": hist_low
        }
        
        reasoning_type = random.choice(["difference", "average"])
        
        if reasoning_type == "difference":
            diff_type = random.choice(["temp_range", "compare_hist_high", "compare_hist_low"])
            
            if diff_type == "temp_range":
                steps, conclusion = reasoning_gen.generate_difference_reasoning(
                    high_temp, low_temp, "最高温度", "最低温度", "℃"
                )
                target_col = "最高温度"
                full_text = f"{steps}\n\n【结论】{city}{date}昼夜温差为{high_temp - low_temp}℃"
                
            elif diff_type == "compare_hist_high":
                steps, conclusion = reasoning_gen.generate_difference_reasoning(
                    high_temp, hist_high, "今日最高温", "历史同期最高", "℃"
                )
                target_col = "最高温度"
                full_text = f"{steps}\n\n【结论】{city}{date}最高温{high_temp}℃，{conclusion}"
                
            else:
                steps, conclusion = reasoning_gen.generate_difference_reasoning(
                    low_temp, hist_low, "今日最低温", "历史同期最低", "℃"
                )
                target_col = "最低温度"
                full_text = f"{steps}\n\n【结论】{city}{date}最低温{low_temp}℃，{conclusion}"
                
        else:
            avg_temp = round((high_temp + low_temp) / 2, 1)
            steps = f"""【推理步骤】
1. 获取数据：最高温={high_temp}℃，最低温={low_temp}℃
2. 计算平均温度：(最高温+最低温)/2
3. 代入公式：({high_temp}+{low_temp})/2 = {avg_temp}℃"""
            target_col = "最高温度"
            full_text = f"{steps}\n\n【结论】{city}{date}的平均气温约为{avg_temp}℃，天气{condition}"
        
        schema["samples"].append({
            "schema_name": "天气信息表",
            "schema_id": "weather",
            "row_context": row_data,
            "column_name": target_col,
            "cell_value": row_data[target_col],
            "text_description": full_text,
            "reasoning_type": reasoning_type
        })
    
    return schema


def generate_finance_schema() -> Dict[str, Any]:
    companies = ["腾讯", "阿里巴巴", "字节跳动", "美团", "京东", "百度", "拼多多", "网易"]
    
    schema = {
        "name": "财务数据表",
        "schema_id": "finance",
        "description": SCHEMA_METADATA["财务数据表"]["description"],
        "columns": SCHEMA_METADATA["财务数据表"]["columns"],
        "samples": []
    }
    
    for _ in range(config.data.samples_per_schema):
        company = random.choice(companies)
        quarter = f"Q{random.randint(1, 4)}"
        revenue = random.randint(100, 1000)
        profit = random.randint(int(revenue * 0.05), int(revenue * 0.4))
        cost = revenue - profit
        total_revenue = random.randint(int(revenue * 10), int(revenue * 50))
        employees = random.randint(1000, 50000)
        
        row_data = {
            "公司名称": company,
            "季度": quarter,
            "营收": revenue,
            "净利润": profit,
            "成本": cost,
            "总营收": total_revenue,
            "员工人数": employees
        }
        
        reasoning_type = random.choice(["percentage", "proportion", "ratio"])
        
        if reasoning_type == "percentage":
            margin = round(profit / revenue * 100, 1)
            steps = f"""【推理步骤】
1. 获取数据：净利润={profit}亿，营收={revenue}亿
2. 计算利润率：净利润/营收 × 100%
3. 代入公式：{profit}/{revenue} × 100% = {margin}%"""
            target_col = "净利润"
            full_text = f"{steps}\n\n【结论】{company}{quarter}净利润率为{margin}%"
            
        elif reasoning_type == "proportion":
            steps, conclusion = reasoning_gen.generate_proportion_reasoning(
                revenue, total_revenue, f"{company}{quarter}营收", "年度总营收"
            )
            target_col = "营收"
            full_text = f"{steps}\n\n【结论】{conclusion}"
            
        else:
            per_capita = round(revenue * 10000 / employees, 1)
            steps = f"""【推理步骤】
1. 获取数据：营收={revenue}亿，员工数={employees}人
2. 计算人均营收：营收×10000/员工数
3. 代入公式：{revenue}×10000/{employees} = {per_capita}万元/人"""
            target_col = "营收"
            full_text = f"{steps}\n\n【结论】{company}人均营收约为{per_capita}万元"
        
        schema["samples"].append({
            "schema_name": "财务数据表",
            "schema_id": "finance",
            "row_context": row_data,
            "column_name": target_col,
            "cell_value": row_data[target_col],
            "text_description": full_text,
            "reasoning_type": reasoning_type
        })
    
    return schema


def generate_anti_hallucination_samples() -> List[Dict]:
    """生成反幻觉训练样本，教模型识别不属于当前schema的列名"""
    
    anti_samples = []
    schema_names = list(SCHEMA_METADATA.keys())
    
    for schema_name in schema_names:
        metadata = SCHEMA_METADATA[schema_name]
        forbidden_cols = metadata["forbidden_columns"]
        
        for forbidden_col in forbidden_cols:
            row_context = {col: "测试值" for col in metadata["columns"][:3]}
            
            prompt = f"""<|begin_of_thought|>【Schema验证】
当前表格：{schema_name}
当前表格列名：{', '.join(metadata['columns'])}

行上下文：{json.dumps(row_context, ensure_ascii=False)}
目标列：{forbidden_col}
单元格值：测试值

请问："{forbidden_col}"是否属于"{schema_name}"的列？如果不属于，请说明正确的列名范围。
<|end_of_thought|>"""
            
            response = f"""【Schema验证结论】
"{forbidden_col}"不属于"{schema_name}"的列。
"{schema_name}"的正确列名范围是：{', '.join(metadata['columns'])}。
请从上述正确列名中选择目标列。"""
            
            anti_samples.append({
                "schema_name": schema_name,
                "schema_id": metadata["id"],
                "row_context": row_context,
                "column_name": forbidden_col,
                "cell_value": "测试值",
                "text_description": response,
                "reasoning_type": "schema_validation",
                "is_anti_hallucination": True
            })
    
    return anti_samples


def split_dataset(samples: List[Dict]) -> Dict[str, List]:
    random.shuffle(samples)
    n = len(samples)
    train_end = int(n * config.data.train_ratio)
    val_end = train_end + int(n * config.data.val_ratio)
    
    return {
        "train": samples[:train_end],
        "validation": samples[train_end:val_end],
        "test": samples[val_end:]
    }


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


REASONING_TYPES = {
    "growth_rate": "增长率计算：计算同比/环比增长率",
    "proportion": "占比计算：计算部分占总体的比例",
    "ranking": "排名分析：分析排名和百分位",
    "difference": "差值计算：计算两个数值的差异",
    "average": "平均值计算：计算多个数值的平均值",
    "ratio": "比例计算：计算两个数值的比例",
    "percentage": "百分比计算：计算百分比指标"
}


def main():
    os.makedirs(config.data.output_dir, exist_ok=True)
    
    schemas = [
        generate_sales_schema(),
        generate_employee_schema(),
        generate_product_schema(),
        generate_student_schema(),
        generate_weather_schema(),
        generate_finance_schema()
    ]
    
    all_samples = []
    for schema in schemas:
        all_samples.extend(schema["samples"])
    
    anti_samples = generate_anti_hallucination_samples()
    print(f"生成反幻觉样本: {len(anti_samples)} 条")
    all_samples.extend(anti_samples)
    
    with open(os.path.join(config.data.output_dir, "schema_metadata.json"), "w", encoding="utf-8") as f:
        json.dump(SCHEMA_METADATA, f, ensure_ascii=False, indent=2)
    print("Schema元数据已保存")
    
    datasets = split_dataset(all_samples)
    
    for split_name, samples in datasets.items():
        formatted_data = []
        for sample in samples:
            enable_reasoning = sample.get("reasoning_type") not in [None, "schema_validation"]
            
            schema_name = sample.get("schema_name")
            schema_columns = None
            if schema_name and schema_name in SCHEMA_METADATA:
                schema_columns = SCHEMA_METADATA[schema_name]["columns"]
            
            prompt = format_prompt(
                sample["row_context"],
                sample["column_name"],
                sample["cell_value"],
                enable_reasoning,
                sample.get("reasoning_type"),
                schema_name,
                schema_columns
            )
            formatted_data.append({
                "prompt": prompt,
                "response": sample["text_description"],
                "reasoning_type": sample.get("reasoning_type"),
                "schema_id": sample.get("schema_id"),
                "schema_name": sample.get("schema_name"),
                "is_anti_hallucination": sample.get("is_anti_hallucination", False)
            })
        
        output_path = os.path.join(config.data.output_dir, f"{split_name}.json")
        with open(output_path, "w", encoding="utf-8") as f:
            json.dump(formatted_data, f, ensure_ascii=False, indent=2)
        
        print(f"{split_name}集: {len(formatted_data)} 条样本，已保存至 {output_path}")
    
    for i, schema in enumerate(schemas, 1):
        schema_path = os.path.join(config.data.output_dir, f"schema_{i}.json")
        with open(schema_path, "w", encoding="utf-8") as f:
            json.dump(schema, f, ensure_ascii=False, indent=2)
        print(f"Schema {i} ({schema['name']}) 已保存至 {schema_path}")
    
    print("\n数据生成完成！")
    print(f"总样本数: {len(all_samples)}")
    print(f"训练集: {len(datasets['train'])}")
    print(f"验证集: {len(datasets['validation'])}")
    print(f"测试集: {len(datasets['test'])}")
    
    reasoning_stats = {}
    schema_stats = {}
    for sample in all_samples:
        rt = sample.get("reasoning_type", "none")
        sid = sample.get("schema_name", "unknown")
        reasoning_stats[rt] = reasoning_stats.get(rt, 0) + 1
        schema_stats[sid] = schema_stats.get(sid, 0) + 1
    
    print("\n推理类型分布:")
    for rt, count in reasoning_stats.items():
        print(f"  {rt}: {count}")
    
    print("\nSchema分布:")
    for sid, count in schema_stats.items():
        print(f"  {sid}: {count}")


if __name__ == "__main__":
    main()
