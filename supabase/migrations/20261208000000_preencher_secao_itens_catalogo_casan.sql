-- Preenche a "Seção" dos itens do catálogo oficial da CASAN com o texto
-- EXATO dos cabeçalhos de categoria que aparecem na planilha oficial
-- ("Planilha_Casan.xls" / "Med01_-_Ilha_Norte_-_1529.xls", enviadas pelo
-- usuário), extraído célula a célula desses arquivos reais (962 linhas,
-- 822 itens).
--
-- Pedido do usuário em 08/12/2026, ao comparar a planilha exportada com o
-- boletim oficial de novo: "A exportação da planilha ainda não está igual
-- a da casan". O que faltava: a planilha oficial intercala, entre os
-- itens, linhas de cabeçalho de categoria em vários níveis (ex.: antes do
-- item [10102] aparecem, em sequência, "REFORMA E MANUTENÇÃO CIVIL" >
-- "UNIDADES OPERACIONAIS AGGF/AMLN" > "CANTEIRO DE OBRAS" > "CONSTRUÇÃO DO
-- CANTEIRO") — a versão anterior (04/12/2026) usava só uma seção única
-- "Geral" para todos os itens.
--
-- Cada linha abaixo guarda, no campo `secao` (já existente, uma por
-- item), o texto de UMA OU MAIS linhas de cabeçalho separadas por quebra
-- de linha (\n) — só as que aparecem de fato ANTES daquele item na
-- planilha oficial (as que não mudaram desde o item anterior não se
-- repetem, exatamente como no arquivo original). A tela e a exportação
-- (PDF/Excel) devem imprimir cada linha do texto como uma linha de
-- cabeçalho separada, e tratar qualquer item com `secao` vazia como
-- "continuação" do cabeçalho mais recente (não começa uma seção nova).
--
-- Casa por `codigo` (código da CASAN, ex.: "10102"), que é o mesmo em
-- todos os contratos (catálogo compartilhado — ver
-- 20261127050000_importar_catalogo_casan_todos_contratos.sql). Só atualiza
-- itens que ainda não têm seção preenchida, para não sobrescrever um
-- ajuste manual que o usuário já tenha feito.
with cabecalhos_catalogo (codigo, cabecalhos) as (
  values
    ('10102', 'REFORMA E MANUTENÇÃO CIVIL
UNIDADES OPERACIONAIS AGGF/AMLN
CANTEIRO DE OBRAS
CONSTRUÇÃO DO CANTEIRO'),
    ('10201', 'PLACA DE OBRA'),
    ('10301', 'VEICULO PARA FISCALIZAÇÃO'),
    ('10401', 'ADMINISTRAÇÃO LOCAL'),
    ('20201', 'SERVIÇOS TÉCNICOS
VERIFICAÇÃO DE INTERFERENCIAS'),
    ('20301', 'LOCAÇÃO'),
    ('20401', 'CADASTRO'),
    ('30101', 'SERVIÇOS PRELIMINARES
PREPARO DO TERRENO'),
    ('30201', 'TRÂNSITO E SEGURANÇA'),
    ('30401', 'SUSTENTAÇÃO DIVERSAS'),
    ('30501', 'DEMOLIÇÕES E CORTES'),
    ('30701', 'REMOÇÃO DE PINTURA ANTIGA'),
    ('40101', 'MOVIMENTO DE TERRA
ESCAVAÇÃO EM GERAL'),
    ('40201', 'ESCAVAÇÃO MANUAL DE ÁREAS, VALAS, POÇOS E CAVAS'),
    ('40301', 'ESCAVAÇÃO MECANIZADA DE VALAS, POÇOS E CAVAS'),
    ('40401', 'ESCAVAÇÃO DE ROCHA EM VALAS, POÇOS E CAVAS'),
    ('40501', 'ATERRO/REATERRO EM ÁREAS'),
    ('40601', 'ATERRO/REATERRO DE VALAS, POÇOS E CAVAS'),
    ('40701', 'ESCAVAÇÃO DE ROCHA COM ARGAMASSA EXPANSIVA'),
    ('40801', 'CARGA, TRANSPORTE E DESCARGA'),
    ('50101', 'ESCORAMENTO
ESCORAMENTO DE MADEIRA EM VALAS E CAVAS'),
    ('50201', 'ESCORAMENTO METÁLICO EM VALAS, CAVAS E POÇOS'),
    ('50301', 'ESCORAMENTO MISTO EM VALAS - TIPO HAMBURGUES'),
    ('50602', 'ESCORAMENTO BLINDADO EM VALAS'),
    ('60101', 'ESGOTAMENTO E DRENAGEM
ESGOTAMENTO COM BOMBA'),
    ('60201', 'REBAIXAMENTO DE LENÇOL FREÁTICO'),
    ('60301', 'DRENAGEM SUPERFICIAL'),
    ('60401', 'DRENAGEM SUBTERRANEA COM TUBO PVC PERFURADO'),
    ('60601', 'DRENAGEM SUBTERRANEA COM TUBO DE CONCRETO POROSO'),
    ('60701', 'DRENAGEM  COM MANTA'),
    ('60801', 'DRENAGEM  COM MATERIAL GRANULAR'),
    ('70101', 'OBRAS DE CONTENÇÃO
ENSECADEIRAS'),
    ('70201', 'GABIÕES'),
    ('70301', 'ENROCAMENTO E PROTEÇÃO DE TALUDES'),
    ('80201', 'FUNDAÇÕES E ESTRUTURAS
ESTACAS'),
    ('80301', 'ANCORAGENS E ENGASTAMENTOS'),
    ('80401', 'LASTRO'),
    ('80601', 'FORMAS'),
    ('80701', 'CIMBRAMENTOS'),
    ('80802', 'ARMADURAS'),
    ('80902', 'CONCRETO NÃO ESTRUTURAL'),
    ('81003', 'CONCRETO ESTRUTURAL'),
    ('81101', 'CONCRETO/ARGAMASSA PROJETADA'),
    ('81301', 'LAJES PRÉ-FABRICADAS DE CONCRETO'),
    ('81501', 'SERVIÇOS COMPLEMENTARES AS OBRAS DE CONCRETO'),
    ('81712', 'POÇO DE VISITA EM ANEIS DE CONCRETO'),
    ('81801', 'CAIXA DE PROTEÇÃO'),
    ('81901', 'CAIXA DE ALVENARIA COM TIJOLOS MACIÇO DE 1 VEZ'),
    ('82001', 'CAIXA DE ALVENARIA COM TIJOLOS MACIÇOS DE 1/2 VEZ'),
    ('82101', 'DISPOSITIVO ESPECIAIS E ESTRUTURAS ACESSÓRIAS'),
    ('90101', 'ASSENTAMENTO
ASSENTAMENTO DE TUBOS E CONEXÕES F°F°, JUNTA ELÁSTICA'),
    ('90301', 'ASSENTAMENTO DE TUBOS E CONEXÕES EM AÇO, JUNTA ELÁSTICA'),
    ('90401', 'ASSENTAMENTO DE TUBOS E CONEXÕES EM PVC, JUNTA SOLDÁVEL'),
    ('90501', 'ASSENTAMENTO DE TUBOS E CONEXÕES EM PVC, RPVC, PVC  DEFºFº, PRFV,   JUNTA ELÁSTICA'),
    ('90601', 'ASSENTAMENTO DE TUBOS E CONEXÕES EM PEAD ATÉ DIÂMENTRO 280MM'),
    ('91301', 'CARGA, TRANSPORTE E DESCARGA DE TUBOS E CONEXÕES EM F°F° OU EM AÇO'),
    ('92001', 'CARGA, TRANSPORTE E DESCARGA DE TUBOS EM CONCRETO'),
    ('100101', 'PAVIMENTAÇÃO
REMOÇÃO DE PAVIMENTAÇÃO'),
    ('100201', 'REPOSIÇÃO DE PAVIMENTAÇÃO'),
    ('100303', 'EXECUÇÃO DE PAVIMENTAÇÃO ASFALTICA'),
    ('100403', 'REGULARIZAÇÃO E REVESTIMENTO'),
    ('110101', 'LIGAÇÕES PREDIAIS
LIGAÇÕES PREDIAIS DE ÁGUA EM REDE A SER IMPLANTADA'),
    ('110201', 'LIGAÇÕES PREDIAIS DE ESGOTO EM REDE A SER IMPLANTADA'),
    ('120103', 'FECHAMENTO
ALVENARIA'),
    ('120201', 'COBERTURAS'),
    ('120302', 'ESQUADRIAS E FERRAGENS'),
    ('120401', 'VIDROS'),
    ('120502', 'DISPOSITIVO DE PROTEÇÃO E ACESSO'),
    ('120601', 'COMPLEMENTOS ARQUITETONICOS E DIVISÓRIAS'),
    ('130101', 'REVESTIMENTO E TRATAMENTO DE SUPERFÍCIE
PISOS, TETOS E PAREDES'),
    ('130201', 'IMPERMEABILIZAÇÃO / PROTEÇÃO'),
    ('130301', 'PINTURA'),
    ('140101', 'INSTALAÇÕES PREDIAIS
INSTALAÇÕES DE TUBULAÇÕES E CONEXÕES DE ÁGUA EM PVC RÍGIDO SOLDAVEL'),
    ('140301', 'INSTALAÇÕES DE TUBULAÇÕES E CONEXÕES DE ESGOTO EM PVC RÍGIDO'),
    ('140401', 'INSTALAÇÕES DE PEÇAS E APARELHOS HIDRAULICOS SANITÁRIOS'),
    ('140501', 'EXECUÇÃO DE FOSSA E POÇOS ABSORVENTES'),
    ('140713', 'INSTALAÇÕES DE CABOS ELÉTRICOS'),
    ('140802', 'INSTALAÇÕES DE CABOS ELÉTRICOS DE COBRE NU'),
    ('140901', 'INSTALAÇÕES DE ELETRODUTOS EM PVC RÍGIDO, EMBUTIDO'),
    ('141201', 'INSTALAÇÕES DE ELETRODUTOS EM POLIETILENO FLEXIVEL EMBUTIDO'),
    ('141301', 'INSTALAÇÕES DE PEÇAS E APARELHOS ELÉTRICOS'),
    ('141401', 'ENTRADA GERAL'),
    ('141501', 'CAIXA DE MEDIDORES'),
    ('150101', 'INSTALAÇÕES DE PRODUÇÃO
MONTAGEM ELETRO-MECÂNICA'),
    ('150201', 'INSTALAÇÃO DE PERFIL I - MONOVIA'),
    ('150802', 'MONTAGEM EM GERAL'),
    ('151001', 'MONTAGEM DE TUBOS E CONEXÕES'),
    ('160101', 'URBANIZAÇÃO
PORTÃO'),
    ('160201', 'CERCA'),
    ('160301', 'ALAMBRADO'),
    ('160401', 'PAISAGISMO'),
    ('170102', 'SERVIÇOS DIVERSOS
ANDAIMES'),
    ('170401', 'POÇOS EM ANÉIS DE CONCRETO'),
    ('190720', 'SERVIÇOS OPERACIONAIS
LIMPEZA E CONSERVAÇÃO EM GERAL'),
    ('191101', 'CARGA, TRANSPORTE E DESCARGA - MANUTENÇÃO'),
    ('191201', 'CONCRETO ESTRUTURAL - MANUTENÇÃO')
)
update public.contrato_itens ci
set secao = m.cabecalhos
from cabecalhos_catalogo m
where ci.codigo = m.codigo
  and (ci.secao is null or trim(ci.secao) = '');
