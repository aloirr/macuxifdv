// Documento mínimo, sem links, metadados ou arquivos externos. Apenas para exercitar
// o visor nativo. A ficha real não fornece PDF na versão auditada.
export const arquivoPdf = 'bbbbbbbb-0003-4000-8000-000000000001';

export function documento() {
  const objetos = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R 5 0 R] /Count 2 >>'];
  for (let i = 1; i <= 2; i++) {
    const texto = 'BT /F1 26 Tf 50 700 Td (FDV - Documento de teste - ' + i + '/2) Tj ET\n';
    objetos.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Contents ' + (i * 2 + 2) +
      ' 0 R /Resources << /Font << /F1 7 0 R >> >> >>',
      '<< /Length ' + texto.length + ' >>\nstream\n' + texto + 'endstream');
  }
  objetos.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');
  let pdf = '%PDF-1.4\n';
  let tabela = 'xref\n0 8\n0000000000 65535 f \n';
  objetos.forEach((objeto, i) => {
    tabela += String(pdf.length).padStart(10, '0') + ' 00000 n \n';
    pdf += (i + 1) + ' 0 obj\n' + objeto + '\nendobj\n';
  });
  return Buffer.from(pdf + tabela + 'trailer\n<< /Size 8 /Root 1 0 R >>\nstartxref\n' + pdf.length + '\n%%EOF\n');
}
