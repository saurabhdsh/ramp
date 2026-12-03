"""500-row open-RGS upload sample with the RMG extract's 132 columns.

Output: samples/Open_RGS_500.xlsx
Run: python3 scripts/make_open_rgs_500.py
"""
import datetime as dt
import os
import random

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter

random.seed(20261203)
TODAY = dt.date(2026, 12, 3)
OUT = os.path.join(os.path.dirname(__file__), "..", "samples", "Open_RGS_500.xlsx")
NA = "Not Available"
N = 500

HEADERS = [
    "Bps Flag",
    "Ba Company Name",
    "Primary Competency Proficiency Details",
    "Currency",
    "Cust Evalutn Flag",
    "Du Name",
    "Employee Customer Evaluation Initiated Date",
    "Customer Name",
    "Confirmed Person Type",
    "Confirmed Employee Number",
    "Employee DU Initiated Date",
    "Evaluator Emp Id",
    "Evaluator Emp Name",
    "GBAMS Confirmed Employee Number",
    "Gbams Confirmed Employee Name",
    "Gbams Rmg Id",
    "Gbams Rmg Name",
    "Gbams Proposed Name",
    "Group Customer Name",
    "Group Customer Same",
    "Grs Confirmed Employee Name",
    "Grs Proposed Candidate Name",
    "Grs Confirmed Employee Number",
    "Grs Rmg Id",
    "Grs Status",
    "Grs Rmg Name",
    "Horizontal BG / Cluster",
    "Horizontal Parent Iou",
    "Horizontal Child Iou",
    "Last Action Date",
    "Microskill Proficiency Dtls",
    "No of Associates Proposed",
    "Onsite/ Offshore",
    "Number of Recalled Associate",
    "Opportunity Remaining Headcount",
    "Opportunity Total Headcount",
    "Preferred Source Of Staffing",
    "Project Du",
    "Project Type",
    "Proposed Associate Status",
    "Proposed By Name",
    "Proposed By Number",
    "Proposed By Role",
    "Proposed Date",
    "Re-Open Flag",
    "Realization",
    "Replacement Employee Number",
    "Required Designation",
    "Requirement external sub status",
    "Requirement sub status",
    "WON/SWON",
    "Up/Cross Skilled Resource",
    "Total Experience",
    "Staffing Reason",
    "Role",
    "Rmg Offshore Branch",
    "Branch Mapping",
    "RGS Creation Source",
    "Requirement Status",
    "Requirement Start Date",
    "Month",
    "QTR",
    "Requirement Pending With",
    "Person Type",
    "Requirement Parent Iou",
    "Requirement Branch",
    "Requirement Id",
    "Requirement Geography",
    "Requirement End Date",
    "Requirement Country",
    "Requirement Type",
    "Requirement Category",
    "Requirement BG / Cluster",
    "Requestor Employee Name",
    "Requestor Employee ID",
    "Request Id",
    "Employee Customer Evaluation Flag",
    "Confirmed Date",
    "Confirmed Employee Name",
    "Associate required in Requirement Country / Any Country",
    "Requirement Child Iou",
    "RGS Confirmed by Role",
    "RGS Confirmed by",
    "Reqt Confirmed Name",
    "Request Created On",
    "Additional Information",
    "Billing Start Date",
    "Categorization",
    "Closed Date",
    "Confirmed Employee (Depute Branch)",
    "Competency Type",
    "Certification Details",
    "Cancelled Date",
    "Client Geography",
    "Confirmed By (Depute Branch)",
    "Etl Load Date",
    "Emp New Parent Iou",
    "GBAMS RGS Status",
    "Gbams Status",
    "GRS RGS Status",
    "HiTalent Flag",
    "HiTalent Source",
    "Interbg Status",
    "Internal Status",
    "Is Reqt for Customer Location",
    "Internship type",
    "Key Responsibilities",
    "IWMS New Old Flag",
    "Internship Flag",
    "Opportunity Id",
    "Opportunity Name",
    "Opportunity Start Date",
    "Opportunity Stage",
    "Project Number",
    "Reqt Cancelled Name",
    "Reqt Cancelled Number",
    "Reqt Cancelled Role",
    "Reqt Closed Role",
    "Reqt Closed Number",
    "Reqt Closed Name",
    "Requirement City",
    "Requirement creation date",
    "Requirement Location",
    "Rmg Emp No",
    "Rmg Emp Name",
    "Secondary Competency",
    "Sub Sub Categorization",
    "Won SP",
    "SP Mapping",
    "Sub SP",
    "Sub Categorization",
    "Req Cancelled Reason",
]

FIRST = ["Aarav", "Vivaan", "Aditya", "Arjun", "Sai", "Reyansh", "Krishna", "Ishaan", "Rohan", "Karthik", "Rahul", "Vikram", "Siddharth", "Nikhil", "Pranav", "Ananya", "Diya", "Saanvi", "Aadhya", "Kavya", "Priya", "Sneha", "Meera", "Pooja", "Neha", "Divya", "Lakshmi", "Shreya", "Ritika", "Anjali", "Manish", "Deepak", "Suresh", "Ramesh", "Harish", "Gaurav", "Amit", "Varun", "Tarun", "Naveen", "Swati", "Nandini", "Bhavana", "Keerthi", "Harini"]
LAST = ["Sharma", "Iyer", "Nair", "Reddy", "Patel", "Gupta", "Menon", "Rao", "Das", "Banerjee", "Kulkarni", "Joshi", "Pillai", "Mehta", "Chatterjee", "Singh", "Verma", "Krishnan", "Subramanian", "Bose", "Desai", "Agarwal", "Mukherjee", "Hegde", "Shetty", "Naidu", "Kapoor", "Saxena", "Mishra", "Pandey"]

# role, designation band, primary, microskills, secondary, cert, categorization, sub, subsub,
# horizontal bg/parent/child, must-have phrase, nice-to-have phrase, exp lo-hi
ARCH = [
    ("Senior AI Engineer", "IT Analyst", "Generative AI - Proficient", "RAG, LangChain, Python", "Azure OpenAI", "Microsoft Azure AI Engineer Associate", "Artificial Intelligence", "Generative AI Engineering", "Agentic AI", "AI.Cloud", "AI and Data", "Generative AI Engineering", "Generative AI, LangChain, RAG and Python", "Azure OpenAI and FastAPI", (6, 10)),
    ("Java Microservices Developer", "IT Analyst", "Java - Expert", "Spring Boot, Kafka, Microservices", "AWS", "Oracle Certified Professional Java SE", "Application Development", "Java Engineering", "Microservices", "Cloud.Apps", "Application Engineering", "Java and Integration", "Java, Spring Boot, Kafka and Microservices", "AWS and Kubernetes", (5, 8)),
    ("React Frontend Engineer", "IT Analyst", "React - Proficient", "TypeScript, Redux, HTML, CSS", "Next.js", "Meta React Developer", "Digital Engineering", "Frontend Engineering", "React", "Digital.Experience", "Digital", "Web Engineering", "React, TypeScript and Redux", "Next.js and Jest", (4, 7)),
    ("Angular UI Developer", "System Engineer", "Angular - Proficient", "TypeScript, RxJS, HTML", "Node.js", NA, "Digital Engineering", "Frontend Engineering", "Angular", "Digital.Experience", "Digital", "Web Engineering", "Angular, TypeScript and HTML", "Node.js", (3, 6)),
    (".NET Full Stack Developer", "IT Analyst", "C# - Expert", ".NET Core, SQL Server, Angular", "Azure", "Microsoft Certified: Azure Developer", "Application Development", ".NET Engineering", "Full Stack", "Cloud.Apps", "Application Engineering", ".NET", "C#, .NET Core, SQL and Angular", "Azure and Entity Framework", (5, 9)),
    ("Python Data Engineer", "Assistant Consultant", "Python - Expert", "PySpark, Databricks, SQL", "Azure Data Factory", "Databricks Certified Data Engineer", "Data and Analytics", "Data Engineering", "Lakehouse", "AI.Cloud", "AI and Data", "Data Engineering", "Python, PySpark, Databricks and SQL", "Azure Data Factory and Airflow", (6, 10)),
    ("AWS DevOps Engineer", "IT Analyst", "AWS - Proficient", "Terraform, Kubernetes, Jenkins, Docker", "Python", "AWS Solutions Architect Associate", "Cloud Infrastructure", "DevOps", "AWS Platform", "Cloud.Infra", "Cloud", "DevOps", "AWS, Terraform, Kubernetes, Jenkins and Docker", "Python and Ansible", (5, 9)),
    ("Azure Cloud DevOps Engineer", "IT Analyst", "Azure - Proficient", "Azure DevOps, Terraform, AKS", "PowerShell", "AZ-104 Microsoft Azure Administrator", "Cloud Infrastructure", "DevOps", "Azure Platform", "Cloud.Infra", "Cloud", "DevOps", "Azure, Azure DevOps, Terraform and Kubernetes", "PowerShell and Helm", (5, 9)),
    ("Snowflake Data Engineer", "Assistant Consultant", "Snowflake - Proficient", "dbt, SQL, Python", "Airflow", "SnowPro Core", "Data and Analytics", "Data Engineering", "Snowflake", "AI.Cloud", "AI and Data", "Data Platforms", "Snowflake, SQL and Python", "Airflow and AWS", (5, 8)),
    ("Salesforce Developer", "IT Analyst", "Salesforce - Proficient", "Apex, Lightning Web Components", "MuleSoft", "Salesforce Platform Developer I", "Enterprise Applications", "CRM", "Salesforce", "Enterprise.Apps", "Enterprise Solutions", "CRM", "Salesforce, Apex and Lightning Web Components", "MuleSoft", (4, 8)),
    ("SAP FICO Consultant", "Assistant Consultant", "SAP FICO - Expert", "SAP S/4HANA", "SAP MM", "SAP Certified Application Associate - SAP S/4HANA", "Enterprise Applications", "SAP", "Finance", "Enterprise.Apps", "Enterprise Solutions", "SAP", "SAP FICO and SAP S/4HANA", "SAP MM", (7, 12)),
    ("Automation Test Engineer", "System Engineer", "Selenium - Proficient", "Java, Cucumber, TestNG, API Testing", "Jenkins", "ISTQB Certified Tester", "Quality Engineering", "Test Automation", "UI and API", "Quality", "Quality Engineering", "Automation", "Selenium, Java, Cucumber and API Testing", "Jenkins", (3, 7)),
    ("Power BI Developer", "System Engineer", "Power BI - Proficient", "SQL, Data Modeling", "Azure Data Factory", "Microsoft PL-300", "Data and Analytics", "Business Intelligence", "Power BI", "AI.Cloud", "AI and Data", "Analytics", "Power BI, SQL and Data Modeling", "Azure Data Factory", (3, 6)),
    ("ServiceNow Developer", "IT Analyst", "ServiceNow - Proficient", "ITIL, JavaScript", "Flow Designer", "ServiceNow Certified System Administrator", "Enterprise Applications", "ITSM", "ServiceNow", "Enterprise.Apps", "Enterprise Solutions", "ITSM", "ServiceNow, ITIL and JavaScript", "REST API", (4, 8)),
    ("Mainframe Developer", "IT Analyst", "COBOL - Expert", "JCL, DB2, CICS", "IMS", NA, "Application Development", "Mainframe", "COBOL", "Core.Systems", "Core Systems", "Mainframe", "COBOL, JCL, DB2 and CICS", "IMS", (8, 14)),
    ("Node.js Backend Developer", "IT Analyst", "Node.js - Proficient", "Express.js, MongoDB, TypeScript", "AWS Lambda", NA, "Application Development", "JavaScript Engineering", "API", "Cloud.Apps", "Application Engineering", "Node", "Node.js, Express.js, MongoDB and TypeScript", "AWS Lambda", (4, 8)),
    ("Android Developer", "System Engineer", "Android - Proficient", "Kotlin", "Java", "Associate Android Developer", "Digital Engineering", "Mobile", "Android", "Digital.Experience", "Digital", "Mobile", "Android and Kotlin", "Java", (3, 6)),
    ("Informatica ETL Developer", "IT Analyst", "Informatica - Proficient", "Oracle Database, SQL, Data Warehousing", "Shell Scripting", "Informatica PowerCenter Developer", "Data and Analytics", "Data Integration", "ETL", "AI.Cloud", "AI and Data", "Integration", "Informatica, Oracle Database, SQL and Data Warehousing", "Shell Scripting", (5, 9)),
    ("Data Scientist", "Assistant Consultant", "Python - Expert", "Machine Learning, Pandas, NLP", "TensorFlow", "AWS Certified Machine Learning", "Artificial Intelligence", "Data Science", "Machine Learning", "AI.Cloud", "AI and Data", "Data Science", "Python, Machine Learning, Pandas and NLP", "TensorFlow", (5, 9)),
    ("Guidewire PolicyCenter Developer", "Assistant Consultant", "Guidewire - Proficient", "Java, Gosu", "Insurance Domain", "Guidewire PolicyCenter Developer", "Enterprise Applications", "Insurance Platforms", "PolicyCenter", "Enterprise.Apps", "Enterprise Solutions", "Guidewire", "Guidewire, Java and Gosu", "REST API", (5, 9)),
]

ACCOUNTS = [
    ("Elevance Health", "Elevance Health Group", "Life Sciences and Healthcare", "IS-LSHC", "IS-LSHC-Healthcare 2.4", "LSHC North America", "Americas", "United States", "USD", ["Atlanta", "Chicago", "Indianapolis"]),
    ("UnitedHealth Group", "UnitedHealth Group", "Life Sciences and Healthcare", "IS-LSHC", "IS-LSHC-Healthcare 1.1", "LSHC North America", "Americas", "United States", "USD", ["Minneapolis", "Dallas", "Phoenix"]),
    ("CVS Health", "CVS Health Group", "Life Sciences and Healthcare", "IS-LSHC", "IS-LSHC-Healthcare 3.2", "LSHC North America", "Americas", "United States", "USD", ["Woonsocket", "Atlanta", "Chicago"]),
    ("Pfizer", "Pfizer Group", "Life Sciences and Healthcare", "IS-LSHC", "IS-LSHC-Life Sciences 1.3", "LSHC Europe", "Europe", "United States", "USD", ["New York", "Boston", "Chicago"]),
    ("Novartis", "Novartis Group", "Life Sciences and Healthcare", "IS-LSHC", "IS-LSHC-Life Sciences 2.1", "LSHC Europe", "Europe", "Switzerland", "EUR", ["Basel", "London", "Amsterdam"]),
    ("JPMorgan Chase", "JPMorgan Chase Group", "Banking and Financial Services", "BFSI-Banking", "BFSI-Banking 4.2", "BFSI North America", "Americas", "United States", "USD", ["New York", "Chicago", "Dallas"]),
    ("Citi", "Citi Group", "Banking and Financial Services", "BFSI-Banking", "BFSI-Banking 2.8", "BFSI North America", "Americas", "United States", "USD", ["New York", "Tampa", "London"]),
    ("HSBC", "HSBC Group", "Banking and Financial Services", "BFSI-Banking", "BFSI-Banking 1.5", "BFSI UK", "UK", "United Kingdom", "GBP", ["London", "Birmingham"]),
    ("Walmart", "Walmart Group", "Retail and CPG", "Retail-CPG", "Retail-CPG 3.1", "Retail North America", "Americas", "United States", "USD", ["Bentonville", "Dallas", "Atlanta"]),
    ("Unilever", "Unilever Group", "Retail and CPG", "Retail-CPG", "Retail-CPG 1.4", "Retail Europe", "Europe", "United Kingdom", "GBP", ["London", "Amsterdam"]),
    ("Vodafone", "Vodafone Group", "Communications", "CMT-Telecom", "CMT-Telecom 2.2", "CMT Europe", "Europe", "United Kingdom", "GBP", ["London", "Dusseldorf"]),
    ("Shell", "Shell Group", "Energy and Resources", "ERU-Energy", "ERU-Energy 1.6", "Energy Europe", "Europe", "Netherlands", "EUR", ["Amsterdam", "London", "Houston"]),
]

BRANCHES = [
    ("HYDERABAD", "Hyderabad - Synergy Park SEZ"),
    ("PUNE", "Pune - Hinjewadi Phase 2"),
    ("BANGALORE", "Bengaluru - Whitefield SEZ"),
    ("CHENNAI", "Chennai - Siruseri SIPCOT"),
    ("MUMBAI", "Mumbai - Olympus"),
    ("KOLKATA", "Kolkata - Ecospace"),
    ("GURUGRAM", "Gurugram - Candor TechSpace"),
    ("NOIDA", "Noida - Sector 62"),
    ("KOCHI", "Kochi - Infopark"),
]
BRANCH_W = [16, 16, 16, 14, 10, 8, 7, 7, 6]

GRADES = [("System Engineer", 2, 4), ("IT Analyst", 4, 7), ("Assistant Consultant", 7, 10), ("Associate Consultant", 9, 12), ("Consultant", 12, 16)]
MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"]
SOURCES = ["Internal Deployment", "Internal Deployment", "Internal Deployment", "Subcontract", "Gig"]
PROJECT_TYPES = ["Time and Material", "Fixed Price", "Managed Services"]
REASONS = ["New Project Ramp-up", "Backfill", "Additional Demand", "Skill Replacement", "Project Extension"]
PENDING = ["Staffing Team", "Account RMG", "DU RMG", "Delivery Manager", "Customer"]
REQ_TYPES = ["Billable", "Billable", "Billable", "Investment"]
REQ_CATS = ["Strategic Hiring", "Regular Demand", "Critical Replacement"]
CREATION = ["IWMS_NEW_RGS", "IWMS_NEW_RGS", "IWMS_OLD_RGS"]
ROLES_RMG = ["Resource Manager", "RMG Analyst", "Delivery Manager"]
STAGES_OPEN = ["Qualify", "Propose", "Negotiate", "Solutioning"]
WON = ["Pipeline", "SWON", "Pipeline"]
CROSS = ["Not Applicable", "Cross-Skilled", "Up-Skilled", "Not Applicable"]
INTERBG = ["Not Applicable", "Not Applicable", "Intra-BG", "Inter-BG"]
OPS = ["Modernization", "Platform Rebuild", "Run and Change", "Data Platform", "Cloud Migration", "Digital Factory", "AMS Transformation"]


def person():
    return f"{random.choice(FIRST)} {random.choice(LAST)}"


def empno(used):
    while True:
        n = random.randint(1400000, 2299999)
        if n not in used:
            used.add(n)
            return n


def stamp(d):
    return d.strftime("%d-%b-%Y").upper()


def fy_qtr(d):
    # TCS financial year starts in April: Apr–Jun Q1 … Jan–Mar Q4
    return ((d.month - 4) % 12) // 3 + 1


def add_months(d, months):
    m = d.month - 1 + months
    y = d.year + m // 12
    m = m % 12 + 1
    day = min(d.day, [31, 29 if y % 4 == 0 and (y % 100 != 0 or y % 400 == 0) else 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][m - 1])
    return dt.date(y, m, day)


def main():
    used = set()
    wb = Workbook()
    ws = wb.active
    ws.title = "Open RGS"
    ws.append(HEADERS)
    for cell in ws[1]:
        cell.font = Font(bold=True, color="FFFFFF", name="Calibri", size=10)
        cell.fill = PatternFill("solid", fgColor="1D1D1F")
        cell.alignment = Alignment(wrap_text=True, vertical="center")
    ws.row_dimensions[1].height = 32
    ws.freeze_panes = "A2"
    ws.auto_filter.ref = f"A1:{get_column_letter(len(HEADERS))}{N + 1}"

    for i in range(N):
        arch = random.choice(ARCH)
        (role, _desig_hint, primary, micro, secondary, cert, categorization, sub, subsub,
         hbg, hparent, hchild, must, nice, (elo, ehi)) = arch
        # nudge the posted band so the sheet is not one grade per role
        grade_name, glo, ghi = random.choices(GRADES, weights=[12, 34, 28, 16, 10])[0]
        lo, hi = max(glo, elo - 1), max(ghi, glo + 2)
        exp = random.choice([f"{lo}-{hi} Years", f"{lo} to {hi} Years", f"{lo}+ Years", f"{(lo + hi) / 2:.1f} Years"])
        acct, group, bg, parent_iou, child_iou, project_du, geo, country, currency, cities = random.choice(ACCOUNTS)
        if random.random() < 0.12:
            group = group.replace(" Group", " International")
            same_group = "N"
        else:
            same_group = "Y"
        city = random.choice(cities)
        branch, branch_map = random.choices(BRANCHES, weights=BRANCH_W)[0]
        onsite = random.random() < 0.12
        mode = "Onsite" if onsite else "Offshore"
        created = TODAY - dt.timedelta(days=random.randint(4, 70))
        start = TODAY + dt.timedelta(days=random.randint(10, 110))
        end = add_months(start, random.choice([9, 12, 15, 18]))
        last_action = TODAY - dt.timedelta(days=random.randint(0, 12))
        etl = TODAY - dt.timedelta(days=random.randint(0, 2))

        stage = random.choices(["fresh", "sourcing", "proposed", "evaluation"], weights=[38, 27, 20, 15])[0]
        remaining = random.choices([1, 2, 3, 4, 5], weights=[48, 28, 14, 7, 3])[0]
        proposed_n = 0 if stage == "fresh" else random.randint(1, min(4, remaining + 1))
        total_hc = remaining + random.randint(0, 3)
        recalled = 0 if random.random() < 0.8 else 1

        rmg_id = empno(used)
        rmg_name = person()
        requestor_id = empno(used)
        requestor = person()
        proposed_by_id = rmg_id if random.random() < 0.7 else empno(used)
        proposed_by = rmg_name if proposed_by_id == rmg_id else person()
        evaluator_id = empno(used)
        evaluator = person()

        candidate = person() if stage != "fresh" else NA
        proposed_date = stamp(created + dt.timedelta(days=random.randint(1, 10))) if stage != "fresh" else NA
        du_initiated = stamp(created + dt.timedelta(days=random.randint(0, 6))) if stage != "fresh" else NA
        eval_initiated = stamp(created + dt.timedelta(days=random.randint(5, 16))) if stage == "evaluation" else NA

        if stage == "fresh":
            req_status, grs_status, sub_status, proposed_status, internal = "Open", "Open", "Open - Yet to Propose", "Not Proposed", "OPEN"
            ext_sub = "External Sourcing Not Started"
            pending = random.choice(["Staffing Team", "DU RMG"])
            gbams_status = "Open"
        elif stage == "sourcing":
            req_status, grs_status, sub_status, proposed_status, internal = "In Progress", "Sourcing", "Profiles Shared", "Screening", "IN_PROGRESS"
            ext_sub = "External Sourcing Not Required"
            pending = random.choice(["Account RMG", "Staffing Team"])
            gbams_status = "In Progress"
        elif stage == "proposed":
            req_status, grs_status, sub_status, proposed_status, internal = "Proposed", "Proposed", "Associate Proposed", "Proposed to Account", "PROPOSED"
            ext_sub = "External Sourcing Not Required"
            pending = "Delivery Manager"
            gbams_status = "Proposed"
        else:
            req_status, grs_status, sub_status, proposed_status, internal = "Open", "Customer Evaluation", "Customer Evaluation", "Customer Evaluation Initiated", "OPEN"
            ext_sub = "External Sourcing Not Required"
            pending = "Customer"
            gbams_status = "Customer Evaluation"

        cust_eval = "Y" if stage == "evaluation" else "N"
        reopen = "Y" if random.random() < 0.08 else "N"
        hitalent = "Y" if random.random() < 0.1 else "N"
        internship = random.random() < 0.02
        bps = "Y" if random.random() < 0.06 else "N"
        any_country = random.choice(["Any Country", "Any Country", "Requirement Country"])
        customer_loc = "Y" if onsite or random.random() < 0.55 else "N"
        location_label = f"{city} Customer Location" if customer_loc == "Y" else f"{branch.title()} Offshore"
        opp_name = f"{acct.split()[0]} {random.choice(OPS)}"
        extra = (
            f"{role} required for {acct}. Must have {must}. "
            f"Nice to have {nice}. {remaining} position(s) still open, start {stamp(start)}."
        )
        responsibilities = (
            f"Design, build and support the {role.lower()} workstream for {opp_name}. "
            f"Must have hands-on {must}. Exposure to {nice} is a plus."
        )
        rgs_id = f"RGS-2026-{10001 + i}"
        ws.append([
            bps,                                  # 1 Bps Flag
            "TCS",                                # 2 Ba Company Name
            primary,                              # 3 Primary Competency
            currency,                             # 4 Currency
            cust_eval,                            # 5 Cust Evalutn Flag
            child_iou,                            # 6 Du Name
            eval_initiated,                       # 7 Employee Customer Evaluation Initiated Date
            acct,                                 # 8 Customer Name
            NA,                                   # 9 Confirmed Person Type
            NA,                                   # 10 Confirmed Employee Number
            du_initiated,                         # 11 Employee DU Initiated Date
            evaluator_id if stage == "evaluation" else NA,  # 12 Evaluator Emp Id
            evaluator if stage == "evaluation" else NA,     # 13 Evaluator Emp Name
            NA,                                   # 14 GBAMS Confirmed Employee Number
            NA,                                   # 15 Gbams Confirmed Employee Name
            rmg_id,                               # 16 Gbams Rmg Id
            rmg_name,                             # 17 Gbams Rmg Name
            candidate,                            # 18 Gbams Proposed Name
            group,                                # 19 Group Customer Name
            same_group,                           # 20 Group Customer Same
            NA,                                   # 21 Grs Confirmed Employee Name
            candidate,                            # 22 Grs Proposed Candidate Name
            NA,                                   # 23 Grs Confirmed Employee Number
            rmg_id,                               # 24 Grs Rmg Id
            grs_status,                           # 25 Grs Status
            rmg_name,                             # 26 Grs Rmg Name
            hbg,                                  # 27 Horizontal BG / Cluster
            hparent,                              # 28 Horizontal Parent Iou
            hchild,                               # 29 Horizontal Child Iou
            stamp(last_action),                   # 30 Last Action Date
            micro,                                # 31 Microskill Proficiency Dtls
            proposed_n,                           # 32 No of Associates Proposed
            mode,                                 # 33 Onsite/ Offshore
            recalled,                             # 34 Number of Recalled Associate
            remaining,                            # 35 Opportunity Remaining Headcount
            total_hc,                             # 36 Opportunity Total Headcount
            random.choice(SOURCES),               # 37 Preferred Source Of Staffing
            project_du,                           # 38 Project Du
            random.choice(PROJECT_TYPES),         # 39 Project Type
            proposed_status,                      # 40 Proposed Associate Status
            proposed_by if stage != "fresh" else NA,  # 41 Proposed By Name
            proposed_by_id if stage != "fresh" else NA,  # 42 Proposed By Number
            random.choice(ROLES_RMG) if stage != "fresh" else NA,  # 43 Proposed By Role
            proposed_date,                        # 44 Proposed Date
            reopen,                               # 45 Re-Open Flag
            round(random.uniform(32, 58), 2),     # 46 Realization
            NA,                                   # 47 Replacement Employee Number
            grade_name,                           # 48 Required Designation
            ext_sub,                              # 49 Requirement external sub status
            sub_status,                           # 50 Requirement sub status
            random.choice(WON),                   # 51 WON/SWON
            random.choice(CROSS),                 # 52 Up/Cross Skilled Resource
            exp,                                  # 53 Total Experience
            random.choice(REASONS),               # 54 Staffing Reason
            role,                                 # 55 Role
            branch,                               # 56 Rmg Offshore Branch
            branch_map,                           # 57 Branch Mapping
            random.choice(CREATION),              # 58 RGS Creation Source
            req_status,                           # 59 Requirement Status
            stamp(start),                         # 60 Requirement Start Date
            MONTHS[created.month - 1],            # 61 Month
            f"Q{fy_qtr(created)}",                # 62 QTR
            pending,                              # 63 Requirement Pending With
            "TCS Associate" if not internship else "Intern",  # 64 Person Type
            parent_iou,                           # 65 Requirement Parent Iou
            branch,                               # 66 Requirement Branch
            rgs_id,                               # 67 Requirement Id
            geo,                                  # 68 Requirement Geography
            stamp(end),                           # 69 Requirement End Date
            country,                              # 70 Requirement Country
            random.choice(REQ_TYPES),             # 71 Requirement Type
            random.choice(REQ_CATS),              # 72 Requirement Category
            bg,                                   # 73 Requirement BG / Cluster
            requestor,                            # 74 Requestor Employee Name
            requestor_id,                         # 75 Requestor Employee ID
            f"REQ-{610000 + i}",                  # 76 Request Id
            cust_eval,                            # 77 Employee Customer Evaluation Flag
            NA,                                   # 78 Confirmed Date
            NA,                                   # 79 Confirmed Employee Name
            any_country,                          # 80 Associate required in Requirement Country / Any Country
            child_iou,                            # 81 Requirement Child Iou
            NA,                                   # 82 RGS Confirmed by Role
            NA,                                   # 83 RGS Confirmed by
            NA,                                   # 84 Reqt Confirmed Name
            stamp(created),                       # 85 Request Created On
            extra,                                # 86 Additional Information
            stamp(start),                         # 87 Billing Start Date
            categorization,                       # 88 Categorization
            NA,                                   # 89 Closed Date
            NA,                                   # 90 Confirmed Employee (Depute Branch)
            "Technology",                         # 91 Competency Type
            cert,                                 # 92 Certification Details
            NA,                                   # 93 Cancelled Date
            geo,                                  # 94 Client Geography
            NA,                                   # 95 Confirmed By (Depute Branch)
            stamp(etl),                           # 96 Etl Load Date
            parent_iou,                           # 97 Emp New Parent Iou
            gbams_status,                         # 98 GBAMS RGS Status
            gbams_status,                         # 99 Gbams Status
            "Open",                               # 100 GRS RGS Status
            hitalent,                             # 101 HiTalent Flag
            "HiTalent Marketplace" if hitalent == "Y" else NA,  # 102 HiTalent Source
            random.choice(INTERBG),               # 103 Interbg Status
            internal,                             # 104 Internal Status
            customer_loc,                         # 105 Is Reqt for Customer Location
            NA if not internship else random.choice(["Summer", "Off-campus"]),  # 106 Internship type
            responsibilities,                     # 107 Key Responsibilities
            random.choice(CREATION),              # 108 IWMS New Old Flag
            "true" if internship else "false",    # 109 Internship Flag
            1580000 + i,                          # 110 Opportunity Id
            opp_name,                             # 111 Opportunity Name
            stamp(start - dt.timedelta(days=random.randint(10, 40))),  # 112 Opportunity Start Date
            random.choice(STAGES_OPEN),           # 113 Opportunity Stage
            21000000 + i * 17,                    # 114 Project Number
            NA,                                   # 115 Reqt Cancelled Name
            NA,                                   # 116 Reqt Cancelled Number
            NA,                                   # 117 Reqt Cancelled Role
            NA,                                   # 118 Reqt Closed Role
            NA,                                   # 119 Reqt Closed Number
            NA,                                   # 120 Reqt Closed Name
            city,                                 # 121 Requirement City
            stamp(created),                       # 122 Requirement creation date
            location_label,                       # 123 Requirement Location
            f"{rmg_id},{requestor_id}",           # 124 Rmg Emp No
            f"{rmg_name},{requestor}",            # 125 Rmg Emp Name
            secondary,                            # 126 Secondary Competency
            subsub,                               # 127 Sub Sub Categorization
            random.choice(["AI Transformation", "Cloud Transformation", "Digital Core", "Data Modernization"]),  # 128 Won SP
            random.choice(["AI", "Cloud", "Data", "Enterprise Apps"]),  # 129 SP Mapping
            hchild,                               # 130 Sub SP
            sub,                                  # 131 Sub Categorization
            NA,                                   # 132 Req Cancelled Reason
        ])

    widths = {3: 36, 7: 28, 31: 42, 38: 24, 49: 32, 50: 28, 55: 32, 57: 32, 67: 18, 86: 56, 107: 64, 111: 36, 123: 32, 125: 32}
    for idx in range(1, len(HEADERS) + 1):
        ws.column_dimensions[get_column_letter(idx)].width = widths.get(idx, 22)

    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    wb.save(OUT)
    print(f"wrote {N} rows x {len(HEADERS)} columns to {os.path.abspath(OUT)}")


if __name__ == "__main__":
    main()
