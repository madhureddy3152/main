export interface PdfColumn<T> {
  header: string;
  accessor: (item: T) => string | number | null | undefined;
}

export interface PdfSummaryStat {
  label: string;
  value: string | number;
}

export interface ExportPdfOptions<T> {
  title: string;
  subtitle?: string;
  stats?: PdfSummaryStat[];
  columns: PdfColumn<T>[];
  data: T[];
  filename?: string;
}

export function exportToPdf<T>({
  title,
  subtitle,
  stats,
  columns,
  data,
}: ExportPdfOptions<T>) {
  const printWindow = window.open("", "_blank");
  if (!printWindow) {
    alert("Please allow popups to export the PDF report.");
    return;
  }

  const now = new Date();
  const dateStr = now.toLocaleDateString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
  });
  const timeStr = now.toLocaleTimeString("en-US", {
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  });

  const statsHtml = stats && stats.length > 0
    ? `
      <div style="display: flex; gap: 12px; margin-bottom: 20px; flex-wrap: wrap;">
        ${stats.map(s => `
          <div style="flex: 1; min-width: 120px; background: #f8fafc; border: 1px solid #e2e8f0; border-radius: 8px; padding: 10px 14px;">
            <div style="font-size: 10px; font-weight: 700; color: #64748b; text-transform: uppercase; letter-spacing: 0.5px;">${s.label}</div>
            <div style="font-size: 18px; font-weight: 800; color: #0f172a; margin-top: 4px;">${s.value}</div>
          </div>
        `).join("")}
      </div>
    `
    : "";

  const tableHeaders = columns.map(c => `
    <th style="padding: 10px 12px; text-align: left; font-size: 11px; font-weight: 700; color: #475569; background: #f1f5f9; border-bottom: 2px solid #cbd5e1; text-transform: uppercase; letter-spacing: 0.5px;">
      ${c.header}
    </th>
  `).join("");

  const tableRows = data.length > 0
    ? data.map((item, idx) => `
      <tr style="background: ${idx % 2 === 0 ? "#ffffff" : "#f8fafc"}; border-bottom: 1px solid #e2e8f0;">
        ${columns.map(c => `
          <td style="padding: 9px 12px; font-size: 11px; color: #1e293b; vertical-align: top;">
            ${c.accessor(item) ?? "—"}
          </td>
        `).join("")}
      </tr>
    `).join("")
    : `
      <tr>
        <td colspan="${columns.length}" style="padding: 30px; text-align: center; color: #94a3b8; font-size: 12px; font-style: italic;">
          No records found in this view.
        </td>
      </tr>
    `;

  const html = `
    <!DOCTYPE html>
    <html>
      <head>
        <meta charset="utf-8" />
        <title>${title} - ITSM Export</title>
        <style>
          @page {
            size: A4 landscape;
            margin: 15mm;
          }
          * {
            box-sizing: border-box;
            font-family: 'Wix Madefor Display', -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
          }
          body {
            margin: 0;
            padding: 20px;
            color: #0f172a;
            background: #ffffff;
            -webkit-print-color-adjust: exact;
            print-color-adjust: exact;
          }
          .header {
            display: flex;
            justify-content: space-between;
            align-items: flex-start;
            border-bottom: 2px solid #2356C7;
            padding-bottom: 14px;
            margin-bottom: 16px;
          }
          .title {
            font-size: 20px;
            font-weight: 800;
            color: #2A262C;
            margin: 0;
          }
          .subtitle {
            font-size: 11px;
            color: #1B45A8;
            font-weight: 600;
            margin-top: 4px;
          }
          .meta {
            text-align: right;
            font-size: 10px;
            color: #64748b;
          }
          table {
            width: 100%;
            border-collapse: collapse;
            margin-top: 10px;
          }
          .footer {
            margin-top: 24px;
            padding-top: 10px;
            border-top: 1px solid #e2e8f0;
            display: flex;
            justify-content: space-between;
            font-size: 10px;
            color: #94a3b8;
          }
        </style>
      </head>
      <body>
        <div class="header">
          <div>
            <h1 class="title">${title}</h1>
            ${subtitle ? `<div class="subtitle">${subtitle}</div>` : ""}
          </div>
          <div class="meta">
            <div style="font-weight: 700; color: #1B45A8; font-size: 12px;">Enterprise ITSM Platform</div>
            <div>Generated on: <strong>${dateStr} at ${timeStr}</strong></div>
            <div>Total Records: <strong>${data.length}</strong></div>
          </div>
        </div>

        ${statsHtml}

        <table>
          <thead>
            <tr>${tableHeaders}</tr>
          </thead>
          <tbody>
            ${tableRows}
          </tbody>
        </table>

        <div class="footer">
          <div>Confidential — For Internal Enterprise Operations Use Only</div>
          <div>ITSM Service Operations Management System</div>
        </div>

        <script>
          window.onload = function() {
            window.print();
          };
        </script>
      </body>
    </html>
  `;

  printWindow.document.open();
  printWindow.document.write(html);
  printWindow.document.close();
}
