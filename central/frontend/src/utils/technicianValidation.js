export function validateTechnician({ name, email, password, confirmation, emailValid }) {
  const errors = {};
  if (!name.trim()) errors.name = "Indica o nome do técnico.";
  if (!email.trim() || !emailValid) errors.email = "Indica um email válido.";
  if (password.length < 12) errors.password = "Usa uma palavra-passe com pelo menos 12 caracteres.";
  if (!confirmation || confirmation !== password) errors.confirmation = "Confirma a palavra-passe introduzida.";
  return errors;
}
