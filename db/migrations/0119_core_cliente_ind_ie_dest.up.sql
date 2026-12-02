-- Indicador do destinatário no ERP. Ausência de informação mantém a regra de cadastro anterior.
alter table core.cliente add column ind_ie_dest text check (ind_ie_dest in ('1', '2', '9'));
