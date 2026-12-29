// Biblioteca base de exercícios. [nome, grupo, equipamento]
// O id é derivado do nome (b-<slug>) — não renomeie itens já usados, ou o histórico perde o vínculo.
export const GROUPS = ['Peito', 'Costas', 'Ombros', 'Trapézio', 'Bíceps', 'Tríceps', 'Antebraço', 'Abdômen', 'Lombar',
  'Quadríceps', 'Posterior', 'Glúteos', 'Adutores', 'Abdutores', 'Panturrilha', 'Corpo inteiro'];

export const EQUIPMENT = ['Barra', 'Halter', 'Máquina', 'Polia', 'Smith', 'Peso corporal', 'Kettlebell', 'Elástico', 'Outro'];

const RAW = [
  // Peito
  ['Supino reto com barra', 'Peito', 'Barra'], ['Supino inclinado com barra', 'Peito', 'Barra'],
  ['Supino declinado com barra', 'Peito', 'Barra'], ['Supino reto com halteres', 'Peito', 'Halter'],
  ['Supino inclinado com halteres', 'Peito', 'Halter'], ['Supino declinado com halteres', 'Peito', 'Halter'],
  ['Supino reto no Smith', 'Peito', 'Smith'], ['Supino inclinado no Smith', 'Peito', 'Smith'],
  ['Supino máquina', 'Peito', 'Máquina'], ['Supino inclinado máquina', 'Peito', 'Máquina'],
  ['Crucifixo reto com halteres', 'Peito', 'Halter'], ['Crucifixo inclinado com halteres', 'Peito', 'Halter'],
  ['Crucifixo máquina (peck deck)', 'Peito', 'Máquina'], ['Crossover polia alta', 'Peito', 'Polia'],
  ['Crossover polia baixa', 'Peito', 'Polia'], ['Crossover polia média', 'Peito', 'Polia'],
  ['Flexão de braço', 'Peito', 'Peso corporal'], ['Paralelas (foco peito)', 'Peito', 'Peso corporal'],
  ['Pullover com halter', 'Peito', 'Halter'],
  // Costas
  ['Barra fixa pronada', 'Costas', 'Peso corporal'], ['Barra fixa supinada', 'Costas', 'Peso corporal'],
  ['Barra fixa neutra', 'Costas', 'Peso corporal'], ['Barra fixa assistida', 'Costas', 'Máquina'],
  ['Puxada frontal aberta', 'Costas', 'Polia'], ['Puxada frontal fechada (triângulo)', 'Costas', 'Polia'],
  ['Puxada supinada', 'Costas', 'Polia'], ['Puxada unilateral', 'Costas', 'Polia'],
  ['Remada curvada com barra', 'Costas', 'Barra'], ['Remada curvada supinada', 'Costas', 'Barra'],
  ['Remada unilateral com halter (serrote)', 'Costas', 'Halter'], ['Remada baixa sentada', 'Costas', 'Polia'],
  ['Remada cavalinho (T-bar)', 'Costas', 'Barra'], ['Remada máquina', 'Costas', 'Máquina'],
  ['Remada articulada unilateral', 'Costas', 'Máquina'], ['Remada apoiada no banco (chest supported)', 'Costas', 'Halter'],
  ['Remada Pendlay', 'Costas', 'Barra'], ['Pulldown braços estendidos', 'Costas', 'Polia'],
  ['Pullover na polia', 'Costas', 'Polia'], ['Remada invertida', 'Costas', 'Peso corporal'],
  ['Levantamento terra', 'Costas', 'Barra'],
  // Ombros
  ['Desenvolvimento com barra (em pé)', 'Ombros', 'Barra'], ['Desenvolvimento com halteres', 'Ombros', 'Halter'],
  ['Desenvolvimento máquina', 'Ombros', 'Máquina'], ['Desenvolvimento no Smith', 'Ombros', 'Smith'],
  ['Desenvolvimento Arnold', 'Ombros', 'Halter'], ['Elevação lateral com halteres', 'Ombros', 'Halter'],
  ['Elevação lateral na polia', 'Ombros', 'Polia'], ['Elevação lateral máquina', 'Ombros', 'Máquina'],
  ['Elevação frontal com halteres', 'Ombros', 'Halter'], ['Elevação frontal na polia', 'Ombros', 'Polia'],
  ['Crucifixo inverso com halteres', 'Ombros', 'Halter'], ['Crucifixo inverso máquina', 'Ombros', 'Máquina'],
  ['Face pull', 'Ombros', 'Polia'], ['Remada alta', 'Ombros', 'Barra'],
  ['Crucifixo inverso na polia', 'Ombros', 'Polia'],
  // Trapézio
  ['Encolhimento com barra', 'Trapézio', 'Barra'], ['Encolhimento com halteres', 'Trapézio', 'Halter'],
  ['Encolhimento no Smith', 'Trapézio', 'Smith'], ['Encolhimento máquina', 'Trapézio', 'Máquina'],
  // Bíceps
  ['Rosca direta com barra', 'Bíceps', 'Barra'], ['Rosca direta barra W', 'Bíceps', 'Barra'],
  ['Rosca alternada com halteres', 'Bíceps', 'Halter'], ['Rosca martelo', 'Bíceps', 'Halter'],
  ['Rosca concentrada', 'Bíceps', 'Halter'], ['Rosca Scott com barra', 'Bíceps', 'Barra'],
  ['Rosca Scott máquina', 'Bíceps', 'Máquina'], ['Rosca inclinada com halteres', 'Bíceps', 'Halter'],
  ['Rosca na polia', 'Bíceps', 'Polia'], ['Rosca bayesian (polia por trás)', 'Bíceps', 'Polia'],
  ['Rosca spider', 'Bíceps', 'Halter'], ['Rosca martelo na polia (corda)', 'Bíceps', 'Polia'],
  // Tríceps
  ['Tríceps pulley barra', 'Tríceps', 'Polia'], ['Tríceps pulley corda', 'Tríceps', 'Polia'],
  ['Tríceps testa com barra W', 'Tríceps', 'Barra'], ['Tríceps testa com halteres', 'Tríceps', 'Halter'],
  ['Tríceps francês com halter', 'Tríceps', 'Halter'], ['Tríceps francês na polia (overhead)', 'Tríceps', 'Polia'],
  ['Tríceps coice com halter', 'Tríceps', 'Halter'], ['Tríceps coice na polia', 'Tríceps', 'Polia'],
  ['Supino fechado', 'Tríceps', 'Barra'], ['Paralelas (foco tríceps)', 'Tríceps', 'Peso corporal'],
  ['Mergulho no banco', 'Tríceps', 'Peso corporal'], ['Tríceps máquina', 'Tríceps', 'Máquina'],
  ['Tríceps unilateral na polia', 'Tríceps', 'Polia'],
  // Antebraço
  ['Rosca de punho', 'Antebraço', 'Barra'], ['Rosca de punho inversa', 'Antebraço', 'Barra'],
  ['Rosca inversa', 'Antebraço', 'Barra'], ['Farmer walk', 'Antebraço', 'Halter'],
  ['Suspensão na barra (dead hang)', 'Antebraço', 'Peso corporal'],
  // Abdômen
  ['Abdominal supra', 'Abdômen', 'Peso corporal'], ['Abdominal na polia (crunch)', 'Abdômen', 'Polia'],
  ['Abdominal máquina', 'Abdômen', 'Máquina'], ['Elevação de pernas suspenso', 'Abdômen', 'Peso corporal'],
  ['Elevação de pernas no banco', 'Abdômen', 'Peso corporal'], ['Prancha', 'Abdômen', 'Peso corporal'],
  ['Prancha lateral', 'Abdômen', 'Peso corporal'], ['Canoa isométrica (hollow hold)', 'Abdômen', 'Peso corporal'], ['Abdominal infra', 'Abdômen', 'Peso corporal'],
  ['Abdominal oblíquo', 'Abdômen', 'Peso corporal'], ['Roda abdominal', 'Abdômen', 'Outro'],
  ['Pallof press', 'Abdômen', 'Polia'], ['Rotação na polia (lenhador)', 'Abdômen', 'Polia'],
  ['Dead bug', 'Abdômen', 'Peso corporal'],
  // Lombar
  ['Extensão lombar (banco romano)', 'Lombar', 'Peso corporal'], ['Hiperextensão com carga', 'Lombar', 'Outro'],
  ['Good morning', 'Lombar', 'Barra'], ['Bird dog', 'Lombar', 'Peso corporal'], ['Superman isométrico', 'Lombar', 'Peso corporal'],
  // Quadríceps
  ['Agachamento livre', 'Quadríceps', 'Barra'], ['Agachamento frontal', 'Quadríceps', 'Barra'],
  ['Agachamento no Smith', 'Quadríceps', 'Smith'], ['Agachamento hack', 'Quadríceps', 'Máquina'],
  ['Agachamento goblet', 'Quadríceps', 'Halter'], ['Agachamento pêndulo', 'Quadríceps', 'Máquina'],
  ['Leg press 45°', 'Quadríceps', 'Máquina'], ['Leg press horizontal', 'Quadríceps', 'Máquina'],
  ['Cadeira extensora', 'Quadríceps', 'Máquina'], ['Cadeira extensora unilateral', 'Quadríceps', 'Máquina'],
  ['Afundo com halteres', 'Quadríceps', 'Halter'], ['Afundo com barra', 'Quadríceps', 'Barra'],
  ['Passada (avanço caminhando)', 'Quadríceps', 'Halter'], ['Agachamento búlgaro', 'Quadríceps', 'Halter'],
  ['Sissy squat', 'Quadríceps', 'Peso corporal'], ['Step-up no banco', 'Quadríceps', 'Halter'],
  ['Belt squat', 'Quadríceps', 'Máquina'],
  // Posterior
  ['Stiff com barra', 'Posterior', 'Barra'], ['Stiff com halteres', 'Posterior', 'Halter'],
  ['Levantamento terra romeno', 'Posterior', 'Barra'], ['Mesa flexora', 'Posterior', 'Máquina'],
  ['Cadeira flexora', 'Posterior', 'Máquina'], ['Flexora em pé unilateral', 'Posterior', 'Máquina'],
  ['Flexão nórdica', 'Posterior', 'Peso corporal'], ['Stiff unilateral com halter', 'Posterior', 'Halter'],
  ['Levantamento terra sumô', 'Posterior', 'Barra'],
  // Glúteos
  ['Elevação pélvica com barra (hip thrust)', 'Glúteos', 'Barra'], ['Elevação pélvica máquina', 'Glúteos', 'Máquina'],
  ['Ponte de glúteo', 'Glúteos', 'Peso corporal'], ['Ponte de glúteo isométrica', 'Glúteos', 'Peso corporal'], ['Glúteo na polia (coice)', 'Glúteos', 'Polia'],
  ['Glúteo máquina (coice)', 'Glúteos', 'Máquina'], ['Pull-through na polia', 'Glúteos', 'Polia'],
  ['Kettlebell swing', 'Glúteos', 'Kettlebell'],
  ['Agachamento isométrico na parede (wall sit)', 'Quadríceps', 'Peso corporal'],
  // Adutores / Abdutores
  ['Cadeira adutora', 'Adutores', 'Máquina'], ['Adução na polia', 'Adutores', 'Polia'],
  ['Agachamento sumô com halter', 'Adutores', 'Halter'], ['Prancha de Copenhagen', 'Adutores', 'Peso corporal'],
  ['Cadeira abdutora', 'Abdutores', 'Máquina'], ['Abdução na polia', 'Abdutores', 'Polia'],
  ['Abdução com elástico', 'Abdutores', 'Elástico'],
  // Panturrilha
  ['Panturrilha em pé máquina', 'Panturrilha', 'Máquina'], ['Panturrilha sentado', 'Panturrilha', 'Máquina'],
  ['Panturrilha no leg press', 'Panturrilha', 'Máquina'], ['Panturrilha no Smith', 'Panturrilha', 'Smith'],
  ['Panturrilha unilateral com halter', 'Panturrilha', 'Halter'], ['Panturrilha no step', 'Panturrilha', 'Peso corporal'],
  ['Elevação de tibial', 'Panturrilha', 'Outro'],
  // Corpo inteiro
  ['Clean (arremesso)', 'Corpo inteiro', 'Barra'], ['Thruster', 'Corpo inteiro', 'Barra'],
  ['Burpee', 'Corpo inteiro', 'Peso corporal'], ['Sled push', 'Corpo inteiro', 'Outro'],
  ['Turkish get-up', 'Corpo inteiro', 'Kettlebell'], ['Remo ergômetro', 'Corpo inteiro', 'Máquina'],
  ['Bicicleta ergométrica', 'Corpo inteiro', 'Máquina'], ['Escada (simulador)', 'Corpo inteiro', 'Máquina'],
];

export function slug(s) {
  return s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
}

/** Isométricos: registrados por tempo em vez de peso e repetições. */
const POR_TEMPO = new Set(['Prancha', 'Prancha lateral', 'Prancha de Copenhagen', 'Suspensão na barra (dead hang)', 'Canoa isométrica (hollow hold)',
  'Superman isométrico', 'Ponte de glúteo isométrica', 'Agachamento isométrico na parede (wall sit)']);

export const BUILTIN = RAW.map(([nome, grupo, equipamento]) => ({ id: 'b-' + slug(nome), nome, grupo, equipamento, builtin: true, por_tempo: POR_TEMPO.has(nome) }));
