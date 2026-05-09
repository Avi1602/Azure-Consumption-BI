# 📊 Azure Consumption BI — Enterprise BI Platform

<div align="center">

![Power BI](https://img.shields.io/badge/Power_BI-F2C811?style=for-the-badge&logo=powerbi&logoColor=black)
![Azure](https://img.shields.io/badge/Azure-0078D4?style=for-the-badge&logo=microsoftazure&logoColor=white)
![DAX](https://img.shields.io/badge/DAX-512BD4?style=for-the-badge&logo=dotnet&logoColor=white)
![Node.js](https://img.shields.io/badge/Node.js-339933?style=for-the-badge&logo=nodedotjs&logoColor=white)
![Playwright](https://img.shields.io/badge/Playwright-2EAD33?style=for-the-badge&logo=playwright&logoColor=white)
![PowerShell](https://img.shields.io/badge/PowerShell-5391FE?style=for-the-badge&logo=powershell&logoColor=white)

An enterprise-grade Business Intelligence platform for Azure Consumption data, with integrated incident management automation.

</div>

---

## 🧩 Components

### 📊 BI Platform
- Metric validation against source systems for data integrity
- RLS compliance testing with user impersonation
- Slicer audit automation across 10+ production reports
- Screenshot workflows for visual regression testing
- Month-end close support for financial activities

### 🔔 ICM Tracker Tool (`icm-tracker/`)
Automated daily incident report system that:
1. Connects to Microsoft IcM Portal using SSO (Playwright + Edge)
2. Fetches active incidents per team via IcM API with Bearer token auth
3. Auto-detects and validates auto-generated ICMs against report CSV
4. Builds professional HTML emails with summary cards & severity-coded tables
5. Sends via Outlook with configurable scheduling (2x daily via Task Scheduler)

**Key Features:**
- Fuzzy report matching (exact substring + weighted word matching)
- Auto-resolve validated ICMs with discussion message posting
- Multi-team support with per-team incident tables
- New incident highlighting for daily visibility

## 🏗️ Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                  Azure Consumption BI Platform                │
├─────────────────┬─────────────────┬─────────────────────────┤
│  Power BI       │  ICM Tracker    │   Slicer Audit          │
│  Reports        │  (Node.js)      │   (Selenium)            │
├─────────────────┼─────────────────┼─────────────────────────┤
│  DAX Models     │  Playwright     │   Edge WebDriver        │
│  Power Query    │  IcM API        │   SharePoint            │
├─────────────────┴─────────────────┴─────────────────────────┤
│              Azure Pipelines / Task Scheduler                 │
└─────────────────────────────────────────────────────────────┘
```

## 🚀 Quick Start — ICM Tracker

```bash
cd icm-tracker/
cp config.example.json config.json   # Edit with your teams
npm install                           # Install Playwright
.\setup.ps1                           # One-click setup
node fetch-icm-incidents.js           # Run manually
```

## 📊 Impact

| Metric | Result |
|:---:|:---:|
| Reports Monitored | **10+** production |
| Incidents Tracked | **20+ resolved** |
| Validation Coverage | **100%** consistency |
| Refresh Monitoring | **Daily** automated |

---

<div align="center">
  <strong>Built with ❤️ by <a href="https://github.com/Avi1602">Abhishek Gupta</a></strong>
</div>
