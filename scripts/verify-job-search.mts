import { discoverOfficial, searchGenericCompany } from "../api/routes/companySearch";

const companies = process.argv[2] ? [process.argv[2]] : ["恺英网络", "百度"];
const keyword = process.argv[3] ?? "产品经理";

for (const company of companies) {
  const discovery = await discoverOfficial(company);
  const result = await searchGenericCompany(company, keyword, discovery.selected.url);
  console.log(JSON.stringify({
    company,
    keyword,
    officialUrl: result.officialUrl,
    parser: result.parser,
    status: result.status,
    total: result.total,
    exactJobs: result.jobs.slice(0, 3).map(job => ({ title: job.title, url: job.url })),
    warnings: result.warnings,
    notice: result.notice,
  }, null, 2));
}

process.exit(0);