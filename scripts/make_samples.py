"""Generate realistic sample inputs for RAMP.

samples/RGS_Open_Requirements_Sample.xlsx  — RGS dump with report banner rows, mixed date formats,
                                              aliases ("SpringBoot", "K8s"), and JD-only rows.
samples/Talent_Pool_Sample.xlsx             — RMG bench / releasing / allocated pool.

Run: python3 scripts/make_samples.py   (needs openpyxl)
"""
import datetime as dt
import os
import random

from openpyxl import Workbook
from openpyxl.styles import Font, PatternFill

random.seed(42)
OUT = os.path.join(os.path.dirname(__file__), "..", "samples")
os.makedirs(OUT, exist_ok=True)
TODAY = dt.date(2026, 12, 3)

# archetype: key, role title, primary, mandatory, desired, [(alias variants for profiles)], related swaps
ARCH = [
    ("java", "Java Microservices Developer", "Java", ["Spring Boot", "Microservices", "Kafka"], ["AWS", "Kubernetes", "Docker"]),
    ("react", "React Frontend Engineer", "React", ["TypeScript", "Redux", "HTML", "CSS"], ["Next.js", "Jest"]),
    ("angular", "Angular UI Developer", "Angular", ["TypeScript", "RxJS", "HTML"], ["Node.js"]),
    ("dotnet", ".NET Full Stack Developer", "C#", [".NET Core", "SQL Server", "Angular"], ["Azure", "Entity Framework"]),
    ("pyde", "Python Data Engineer", "Python", ["PySpark", "Databricks", "SQL"], ["Azure Data Factory", "Airflow"]),
    ("awsdevops", "AWS DevOps Engineer", "AWS", ["Terraform", "Kubernetes", "Jenkins", "Docker"], ["Python", "Ansible"]),
    ("azdevops", "Azure Cloud DevOps Engineer", "Azure", ["Azure DevOps", "Terraform", "AKS"], ["PowerShell", "Helm"]),
    ("snow", "Snowflake Data Engineer", "Snowflake", ["dbt", "SQL", "Python"], ["Airflow", "AWS"]),
    ("sfdc", "Salesforce Developer", "Salesforce", ["Apex", "Lightning Web Components"], ["MuleSoft"]),
    ("fico", "SAP FICO Consultant", "SAP FICO", ["SAP S/4HANA"], ["SAP MM"]),
    ("qa", "Automation Test Engineer", "Selenium", ["Java", "Cucumber", "TestNG", "API Testing"], ["Jenkins"]),
    ("genai", "Generative AI Engineer", "Python", ["Generative AI", "LangChain", "RAG"], ["Azure OpenAI", "FastAPI"]),
    ("pbi", "Power BI Developer", "Power BI", ["SQL", "Data Modeling"], ["Azure Data Factory"]),
    ("snow_itsm", "ServiceNow Developer", "ServiceNow", ["ITIL", "JavaScript"], []),
    ("mf", "Mainframe Developer", "COBOL", ["JCL", "DB2", "CICS"], []),
    ("node", "Node.js Backend Developer", "Node.js", ["Express.js", "MongoDB", "TypeScript"], ["AWS Lambda"]),
    ("android", "Android Developer", "Android", ["Kotlin"], ["Java"]),
    ("etl", "Informatica ETL Developer", "Informatica", ["Oracle Database", "SQL", "Data Warehousing"], ["Shell Scripting"]),
    ("ds", "Data Scientist", "Python", ["Machine Learning", "Pandas", "NLP"], ["TensorFlow"]),
    ("gw", "Guidewire PolicyCenter Developer", "Guidewire", ["Java", "Gosu"], []),
]
WEIGHT = {"java": 9, "react": 6, "angular": 4, "dotnet": 5, "pyde": 6, "awsdevops": 5, "azdevops": 4, "snow": 3, "sfdc": 3,
          "fico": 2, "qa": 6, "genai": 3, "pbi": 3, "snow_itsm": 2, "mf": 2, "node": 3, "android": 2, "etl": 3, "ds": 2, "gw": 1}

ALIASES = {
    "Spring Boot": ["SpringBoot", "Spring-Boot", "Spring Boot"],
    "Kubernetes": ["K8s", "Kubernetes"],
    "React": ["ReactJS", "React.js", "React"],
    "Node.js": ["NodeJS", "Node JS", "Node.js"],
    "Microservices": ["Micro services", "Microservices"],
    "TypeScript": ["TypeScript", "TS"],
    "Lightning Web Components": ["LWC", "Lightning Web Components"],
    "SAP S/4HANA": ["S4 HANA", "SAP S/4HANA"],
    "Generative AI": ["GenAI", "LLM", "Generative AI"],
    "Machine Learning": ["ML", "Machine Learning", "scikit-learn"],
    "Oracle Database": ["Oracle", "Oracle 19c"],
    "C#": ["C#", "C Sharp"],
    ".NET Core": ["ASP.NET Core", ".NET Core", ".Net 8"],
    "Azure DevOps": ["ADO", "Azure DevOps"],
    "Data Warehousing": ["DWH", "Data Warehousing"],
    "Express.js": ["Express", "ExpressJS"],
}
RELATED = {"React": "Angular", "Angular": "React", "Kafka": "RabbitMQ", "Jenkins": "GitHub Actions", "Terraform": "Ansible",
           "Selenium": "Playwright", "Power BI": "Tableau", "Databricks": "Apache Spark", "AWS": "Azure", "Snowflake": "AWS Redshift",
           "Informatica": "Talend", "AKS": "Amazon EKS", "dbt": "Airflow", "Kotlin": "Java", "PySpark": "Apache Spark", "Redux": "Vue.js"}

CITIES = ["Pune", "Bengaluru", "Chennai", "Hyderabad", "Mumbai", "Kolkata", "Gurugram", "Noida", "Kochi", "Ahmedabad", "Bhubaneswar", "Indore"]
CITY_W = [14, 14, 13, 11, 9, 9, 5, 6, 4, 3, 3, 2]
ONSITE = [("New York", "USA"), ("London", "UK"), ("Toronto", "Canada")]
ACCOUNTS = [("Northwind Bank", "BFSI"), ("Contoso Insurance", "Insurance"), ("Fabrikam Retail", "Retail"), ("Globex Telecom", "CMT"),
            ("Initech Health", "Life Sciences"), ("Umbrella Energy", "Energy"), ("Wayfarer Airlines", "Travel"), ("Stark Manufacturing", "Manufacturing")]
GRADES = [("C1", 2, 4), ("C2", 4, 7), ("C3A", 7, 10), ("C3B", 9, 12), ("C4", 12, 16)]
FIRST = ["Aarav", "Vivaan", "Aditya", "Arjun", "Sai", "Reyansh", "Krishna", "Ishaan", "Rohan", "Karthik", "Rahul", "Vikram", "Siddharth", "Nikhil", "Pranav",
         "Ananya", "Diya", "Saanvi", "Aadhya", "Kavya", "Priya", "Sneha", "Meera", "Pooja", "Neha", "Divya", "Lakshmi", "Shreya", "Ritika", "Anjali",
         "Manish", "Deepak", "Suresh", "Ramesh", "Harish", "Gaurav", "Amit", "Varun", "Tarun", "Naveen", "Swati", "Nandini", "Bhavana", "Keerthi", "Harini"]
LAST = ["Sharma", "Iyer", "Nair", "Reddy", "Patel", "Gupta", "Menon", "Rao", "Das", "Banerjee", "Kulkarni", "Joshi", "Pillai", "Mehta", "Chatterjee",
        "Singh", "Verma", "Krishnan", "Subramanian", "Bose", "Desai", "Agarwal", "Mukherjee", "Hegde", "Shetty", "Naidu", "Kapoor", "Saxena", "Mishra", "Pandey"]


def alias(skill):
    return random.choice(ALIASES.get(skill, [skill]))


def fmt_date(d):
    """Mix of real dates and the text formats RMG exports actually contain."""
    r = random.random()
    if r < 0.6:
        return dt.datetime(d.year, d.month, d.day)
    if r < 0.85:
        return d.strftime("%d-%b-%Y")
    return d.strftime("%d/%m/%Y")


def header_style(ws, row):
    for c in ws[row]:
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor="1D1D1F")


# ── Talent pool ─────────────────────────────────────────────────────────────
def make_pool(n=340):
    wb = Workbook()
    ws = wb.active
    ws.title = "Deployable Pool"
    headers = ["Emp ID", "Employee Name", "Email ID", "Grade", "Designation", "Total Exp (Yrs)", "Base Branch", "Country", "Allocation Status",
               "Release Date", "Current Project", "Primary Skill", "Secondary Skills", "Certifications", "Profile Summary"]
    ws.append(headers)
    header_style(ws, 1)
    keys = [a[0] for a in ARCH]
    used = set()
    for i in range(n):
        a = ARCH[keys.index(random.choices(keys, weights=[WEIGHT[k] for k in keys])[0])]
        key, title, primary, mand, desired = a
        g, lo, hi = random.choices(GRADES, weights=[20, 34, 26, 12, 8])[0]
        exp = round(random.uniform(lo, hi), 1)
        while True:
            name = f"{random.choice(FIRST)} {random.choice(LAST)}"
            if name not in used:
                used.add(name)
                break
        emp = str(2000000 + 1000 + i * 7 + random.randint(0, 6))
        status = random.choices(["Bench", "Releasing", "Allocated", "Serving Notice", "Long Leave"], weights=[44, 26, 25, 3, 2])[0]
        rel = None
        if status == "Releasing":
            rel = TODAY + dt.timedelta(days=random.randint(3, 50))
        elif status == "Allocated":
            rel = TODAY + dt.timedelta(days=random.randint(20, 150))
        elif status == "Bench":
            rel = TODAY - dt.timedelta(days=random.randint(1, 60))
        city = random.choices(CITIES, weights=CITY_W)[0]
        country = "India"
        if random.random() < 0.05:
            city, country = random.choice(ONSITE)
        # skills: mostly the archetype, with realistic noise
        skills = []
        for s in mand:
            r = random.random()
            if r < 0.80:
                skills.append(s)
            elif r < 0.90 and s in RELATED:
                skills.append(RELATED[s])
        for s in desired:
            if random.random() < 0.5:
                skills.append(s)
        prim = primary
        if random.random() < 0.07 and primary in RELATED:
            prim = RELATED[primary]
        # some cross-skilled people
        if random.random() < 0.2:
            other = random.choice(ARCH)
            skills += random.sample(other[3], k=min(2, len(other[3])))
        skills = list(dict.fromkeys(s for s in skills if s != prim))
        def annotate(s):
            r = random.random()
            if r < 0.15:
                return f"{alias(s)} ({random.randint(1, int(exp))} yrs)"
            if r < 0.25:
                return f"{alias(s)} - {random.choice(['Expert', 'Advanced', 'Intermediate'])}"
            return alias(s)
        sec = random.choice([", ", "; ", " | ", ","]).join(annotate(s) for s in skills)
        prim_txt = f"{alias(prim)} ({random.choice(['Expert', 'Advanced'])})" if random.random() < 0.3 else alias(prim)
        certs = []
        if "AWS" in skills or prim == "AWS":
            certs.append(random.choice(["AWS Solutions Architect Associate", "AWS Developer Associate"]))
        if "Azure" in skills or prim == "Azure":
            certs.append("AZ-104")
        if prim == "Salesforce":
            certs.append("Salesforce Platform Developer I")
        if random.random() < 0.15:
            certs.append("PSM I")
        desig = {"C1": "Assistant System Engineer", "C2": "IT Analyst", "C3A": "Assistant Consultant", "C3B": "Associate Consultant", "C4": "Consultant"}[g]
        proj = "" if status == "Bench" else f"{random.choice(ACCOUNTS)[0]} – {random.choice(['Run', 'Modernisation', 'Data Platform', 'Digital'])}"
        summary = f"{exp} yrs experience as {title.lower()}." + (" Worked on cloud migration and CI/CD pipelines." if random.random() < 0.3 else "")
        ws.append([int(emp) if random.random() < 0.7 else emp, name, f"{name.lower().replace(' ', '.')}@example.com", g, desig,
                   exp if random.random() < 0.85 else f"{int(exp)}y {int((exp % 1) * 12)}m", city, country, status,
                   fmt_date(rel) if rel else "", proj, prim_txt, sec, ", ".join(certs), summary])
    for col, w in zip("ABCDEFGHIJKLMNO", [10, 22, 30, 7, 24, 14, 13, 10, 16, 14, 30, 22, 60, 34, 60]):
        ws.column_dimensions[col].width = w
    wb.save(os.path.join(OUT, "Talent_Pool_Sample.xlsx"))


# ── RGS sheet ───────────────────────────────────────────────────────────────
def make_rgs(n=46):
    wb = Workbook()
    cover = wb.active
    cover.title = "Read Me"
    cover.append(["RGS extract — internal use only"])
    cover.append(["Source: RMG portal. Sheet 'Open RGS' holds the requirements."])
    ws = wb.create_sheet("Open RGS")
    ws.append(["RGS Open Requirements Report"])
    ws.append([f"Extracted on {TODAY.strftime('%d-%b-%Y')} · All ISUs"])
    ws.append([])
    headers = ["RGS ID", "Requisition Date", "Customer Name", "Project Name", "ISU", "Role / Designation", "Primary Skill", "Mandatory Skills",
               "Good to Have", "Experience (Yrs)", "Grade", "Location", "Country", "Onsite/Offshore", "No. of Positions", "Required By",
               "Priority", "RGS Status", "Job Description"]
    ws.append(headers)
    header_style(ws, 4)
    keys = [a[0] for a in ARCH]
    for i in range(n):
        a = ARCH[keys.index(random.choices(keys, weights=[WEIGHT[k] for k in keys])[0])]
        key, title, primary, mand, desired = a
        g, lo, hi = random.choices(GRADES[:4], weights=[18, 40, 30, 12])[0]
        rgs = str(4519000 + i * 13 + random.randint(1, 9))
        acct, isu = random.choice(ACCOUNTS)
        onsite = random.random() < 0.08
        if onsite:
            city, country = random.choice(ONSITE)
            mode = "Onsite"
        else:
            r = random.random()
            city = random.choices(CITIES[:8], weights=CITY_W[:8])[0] if r < 0.75 else random.choice(["Any TCS Location", "Pune/Chennai", "Bengaluru / Hyderabad", "Remote"])
            country = "India"
            mode = "Offshore" if city != "Remote" else "Remote"
        req_date = TODAY - dt.timedelta(days=random.randint(2, 75))
        need = TODAY + dt.timedelta(days=random.randint(-5, 45))
        m = [s for s in mand if random.random() < 0.9] or mand[:1]
        mand_txt = random.choice([", ", "; ", " / ", "\n"]).join(alias(s) for s in m)
        if random.random() < 0.2:
            mand_txt = ", ".join(f"{alias(s)} ({random.randint(2, max(3, hi - 2))}+ yrs)" for s in m)
        des_txt = ", ".join(alias(s) for s in desired if random.random() < 0.7)
        exp_txt = random.choice([f"{lo}-{hi}", f"{lo} to {hi} Yrs", f"{lo}+", f"{lo} - {hi} years"])
        jd = f"We need a {title} for {acct}. Must have hands-on experience in {primary}, {', '.join(m)}. " + (
            f"Exposure to {', '.join(desired)} is a plus." if desired else "")
        primary_cell = alias(primary)
        # 10% of rows come with only a JD (skill columns blank) to exercise text extraction
        if random.random() < 0.1:
            primary_cell, mand_txt, des_txt = "", "", ""
        status = random.choices(["Open", "In Progress", "Open", "On Hold", "Fulfilled"], weights=[50, 25, 10, 8, 7])[0]
        ws.append([int(rgs), dt.datetime(req_date.year, req_date.month, req_date.day), acct, f"{acct.split()[0]} {random.choice(['Digital', 'Core Platform', 'Data Lake', 'Cloud Migration', 'AMS'])}",
                   isu, title, primary_cell, mand_txt, des_txt, exp_txt, random.choice([g, g, f"{g}/{GRADES[min(4, GRADES.index((g, lo, hi)) + 1)][0]}"]),
                   city, country, mode, random.choices([1, 2, 3, 5], weights=[60, 25, 10, 5])[0], fmt_date(need),
                   random.choices(["P1 - Critical", "P2 - High", "Medium", "Low"], weights=[25, 35, 30, 10])[0], status, jd])
    # a couple of hard-to-fill requirements
    ws.append([4519911, dt.datetime(2026, 11, 2), "Stark Manufacturing", "Stark Edge", "Manufacturing", "Rust Systems Engineer", "Rust",
               "WebAssembly, Embedded C, RTOS", "C++", "6-9", "C3A", "Bengaluru", "India", "Offshore", 2, fmt_date(TODAY + dt.timedelta(days=10)),
               "P1 - Critical", "Open", "Low-latency edge runtime in Rust compiled to WebAssembly."])
    ws.append([4519925, dt.datetime(2026, 11, 20), "Northwind Bank", "Northwind Payments", "BFSI", "Java Kafka Lead", "Java",
               "Spring Boot, Kafka, Microservices, System Design", "AWS, Kubernetes", "9-12", "C3B", "Pune", "India", "Offshore", 1,
               fmt_date(TODAY + dt.timedelta(days=7)), "P1 - Critical", "Open", "Lead engineer for event-driven payments platform."])
    for col, w in zip("ABCDEFGHIJKLMNOPQRS", [11, 14, 20, 26, 12, 30, 16, 44, 28, 14, 9, 22, 10, 12, 10, 14, 13, 12, 70]):
        ws.column_dimensions[col].width = w
    wb.save(os.path.join(OUT, "RGS_Open_Requirements_Sample.xlsx"))


if __name__ == "__main__":
    make_pool()
    make_rgs()
    print("samples written to", os.path.abspath(OUT))
