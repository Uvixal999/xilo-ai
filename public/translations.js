const LANGUAGES = [
  { code: 'en', name: 'English', native: 'English' },
  { code: 'hi', name: 'Hindi', native: 'हिन्दी' },
  { code: 'es', name: 'Spanish', native: 'Español' },
  { code: 'fr', name: 'French', native: 'Français' },
  { code: 'pt', name: 'Portuguese', native: 'Português' }
];

const TRANS = {
  'app.name': { en: 'XILO AI', hi: 'XILO AI', es: 'XILO AI', fr: 'XILO AI', pt: 'XILO AI' },
  'new.chat': { en: 'New Chat', hi: 'नई चैट', es: 'Nuevo Chat', fr: 'Nouveau Chat', pt: 'Novo Chat' },
  'search.placeholder': { en: 'Search chats...', hi: 'चैट खोजें...', es: 'Buscar chats...', fr: 'Rechercher...', pt: 'Pesquisar...' },
  'no.chats': { en: 'No chats found', hi: 'कोई चैट नहीं मिली', es: 'No se encontraron chats', fr: 'Aucun chat trouvé', pt: 'Nenhum chat encontrado' },
  'export': { en: 'Export', hi: 'निर्यात', es: 'Exportar', fr: 'Exporter', pt: 'Exportar' },
  'export.chat': { en: 'Export Chat', hi: 'चैट निर्यात करें', es: 'Exportar Chat', fr: 'Exporter le Chat', pt: 'Exportar Chat' },
  'theme.toggle': { en: 'Toggle theme', hi: 'थीम बदलें', es: 'Cambiar tema', fr: 'Changer le thème', pt: 'Alternar tema' },
  'delete.chat': { en: 'Delete chat', hi: 'चैट हटाएं', es: 'Eliminar chat', fr: 'Supprimer le chat', pt: 'Excluir chat' },

  'mode.fast': { en: 'Fast', hi: 'तेज़', es: 'Rápido', fr: 'Rapide', pt: 'Rápido' },
  'mode.thinking': { en: 'Thinking', hi: 'सोच', es: 'Reflexivo', fr: 'Réfléchi', pt: 'Reflexivo' },
  'mode.deep': { en: 'Deep', hi: 'गहन', es: 'Profundo', fr: 'Profond', pt: 'Profundo' },
  'mode.deep.full': { en: 'Deep Thinking', hi: 'गहन सोच', es: 'Pensamiento Profundo', fr: 'Réflexion Profonde', pt: 'Pensamento Profundo' },

  'welcome.title': { en: 'How can I help you today?', hi: 'आज मैं आपकी कैसे मदद कर सकता हूं?', es: '¿Cómo puedo ayudarte hoy?', fr: 'Comment puis-je vous aider aujourd\'hui ?', pt: 'Como posso ajudá-lo hoje?' },
  'welcome.subtitle': { en: 'I\'m XILO AI, Ask me anything.', hi: 'मैं XILO AI हूं, मुझसे कुछ भी पूछें।', es: 'Soy XILO AI, pregúntame lo que sea.', fr: 'Je suis XILO AI, demandez-moi n\'importe quoi.', pt: 'Sou XILO AI, pergunte-me qualquer coisa.' },

  'input.placeholder': { en: 'Message XILO...', hi: 'XILO को संदेश...', es: 'Mensaje XILO...', fr: 'Message XILO...', pt: 'Mensagem XILO...' },
  'attach.images': { en: 'Attach images', hi: 'चित्र संलग्न करें', es: 'Adjuntar imágenes', fr: 'Joindre des images', pt: 'Anexar imagens' },
  'disclaimer': { en: 'XILO may produce inaccurate information. Verify important facts.', hi: 'XILO गलत जानकारी उत्पन्न कर सकता है। महत्वपूर्ण तथ्यों की पुष्टि करें।', es: 'XILO puede generar información inexacta. Verifique datos importantes.', fr: 'XILO peut produire des informations inexactes. Vérifiez les faits importants.', pt: 'XILO pode produzir informações imprecisas. Verifique fatos importantes.' },

  'copy.message': { en: 'Copy message', hi: 'संदेश कॉपी करें', es: 'Copiar mensaje', fr: 'Copier le message', pt: 'Copiar mensagem' },
  'edit.message': { en: 'Edit message', hi: 'संदेश संपादित करें', es: 'Editar mensaje', fr: 'Modifier le message', pt: 'Editar mensagem' },
  'delete.message': { en: 'Delete message', hi: 'संदेश हटाएं', es: 'Eliminar mensaje', fr: 'Supprimer le message', pt: 'Excluir mensagem' },
  'regenerate': { en: 'Regenerate response', hi: 'पुनः उत्तर दें', es: 'Regenerar respuesta', fr: 'Régénérer la réponse', pt: 'Regenerar resposta' },

  'copied.clipboard': { en: 'Copied to clipboard', hi: 'क्लिपबोर्ड पर कॉपी हुआ', es: 'Copiado al portapapeles', fr: 'Copié dans le presse-papiers', pt: 'Copiado para área de transferência' },
  'chat.deleted': { en: 'Chat deleted', hi: 'चैट हटा दी गई', es: 'Chat eliminado', fr: 'Chat supprimé', pt: 'Chat excluído' },
  'undo': { en: 'Undo', hi: 'पूर्ववत करें', es: 'Deshacer', fr: 'Annuler', pt: 'Desfazer' },
  'no.export': { en: 'No messages to export', hi: 'निर्यात करने के लिए कोई संदेश नहीं', es: 'No hay mensajes para exportar', fr: 'Aucun message à exporter', pt: 'Nenhuma mensagem para exportar' },
  'chat.exported': { en: 'Chat exported', hi: 'चैट निर्यात हुई', es: 'Chat exportado', fr: 'Chat exporté', pt: 'Chat exportado' },

  'copy.code': { en: 'Copy code', hi: 'कोड कॉपी करें', es: 'Copiar código', fr: 'Copier le code', pt: 'Copiar código' },
  'copy': { en: 'Copy', hi: 'कॉपी करें', es: 'Copiar', fr: 'Copier', pt: 'Copiar' },
  'copied': { en: 'Copied!', hi: 'कॉपी हुआ!', es: '¡Copiado!', fr: 'Copié !', pt: 'Copiado!' },

  'error.message': { en: 'I apologize, but I encountered an error. Please try again.', hi: 'क्षमा करें, एक त्रुटि हुई। कृपया पुनः प्रयास करें।', es: 'Lo siento, ocurrió un error. Por favor, inténtalo de nuevo.', fr: 'Désolé, une erreur est survenue. Veuillez réessayer.', pt: 'Desculpe, ocorreu um erro. Por favor, tente novamente.' },

  'export.plain': { en: 'Plain Text', hi: 'सादा पाठ', es: 'Texto Plano', fr: 'Texte Brut', pt: 'Texto Simples' },
  'export.plain.desc': { en: '.txt — Simple readable format', hi: '.txt — सरल पढ़ने योग्य प्रारूप', es: '.txt — Formato simple legible', fr: '.txt — Format simple et lisible', pt: '.txt — Formato simples legível' },
  'export.json': { en: 'JSON', hi: 'JSON', es: 'JSON', fr: 'JSON', pt: 'JSON' },
  'export.json.desc': { en: '.json — Full data format', hi: '.json — पूर्ण डेटा प्रारूप', es: '.json — Formato de datos completo', fr: '.json — Format de données complet', pt: '.json — Formato de dados completo' },
  'export.md': { en: 'Markdown', hi: 'मार्कडाउन', es: 'Markdown', fr: 'Markdown', pt: 'Markdown' },
  'export.md.desc': { en: '.md — Formatted export', hi: '.md — स्वरूपित निर्यात', es: '.md — Exportación formateada', fr: '.md — Exportation formatée', pt: '.md — Exportação formatada' },

  'settings': { en: 'Settings', hi: 'सेटिंग्स', es: 'Ajustes', fr: 'Paramètres', pt: 'Configurações' },
  'language': { en: 'Language', hi: 'भाषा', es: 'Idioma', fr: 'Langue', pt: 'Idioma' },
  'system.prompt': { en: 'System Prompt', hi: 'सिस्टम प्रॉम्प्ट', es: 'Prompt del Sistema', fr: 'Prompt Système', pt: 'Prompt do Sistema' },
  'system.prompt.hint': { en: 'Custom instructions for the AI. Leave empty to use the default mode prompt.', hi: 'AI के लिए कस्टम निर्देश। डिफ़ॉल्ट मोड प्रॉम्प्ट के लिए खाली छोड़ें।', es: 'Instrucciones personalizadas para la IA. Déjalo vacío para usar el prompt del modo por defecto.', fr: 'Instructions personnalisées pour l\'IA. Laissez vide pour utiliser le prompt du mode par défaut.', pt: 'Instruções personalizadas para a IA. Deixe vazio para usar o prompt do modo padrão.' },
  'search.messages': { en: 'Search messages...', hi: 'संदेश खोजें...', es: 'Buscar mensajes...', fr: 'Rechercher des messages...', pt: 'Pesquisar mensagens...' },
  'voice.input': { en: 'Voice input', hi: 'आवाज इनपुट', es: 'Entrada de voz', fr: 'Entrée vocale', pt: 'Entrada de voz' },
  'voice.listening': { en: 'Listening...', hi: 'सुन रहा है...', es: 'Escuchando...', fr: 'Écoute...', pt: 'Ouvindo...' },
  'voice.not.supported': { en: 'Voice input is not supported in this browser', hi: 'इस ब्राउज़र में आवाज इनपुट समर्थित नहीं है', es: 'La entrada de voz no es compatible con este navegador', fr: 'L\'entrée vocale n\'est pas prise en charge par ce navigateur', pt: 'A entrada de voz não é suportada neste navegador' },

  'export.you': { en: 'You', hi: 'आप', es: 'Tú', fr: 'Vous', pt: 'Você' },
  'export.zyx': { en: 'XILO', hi: 'XILO', es: 'XILO', fr: 'XILO', pt: 'XILO' },

  'image.label': { en: 'Image {n}', hi: 'चित्र {n}', es: 'Imagen {n}', fr: 'Image {n}', pt: 'Imagem {n}' },

  'search.web': { en: 'Search web for current question', hi: 'वर्तमान प्रश्न के लिए वेब खोजें', es: 'Buscar en la web', fr: 'Rechercher sur le web', pt: 'Pesquisar na web' },
  'new.folder': { en: 'New folder', hi: 'नया फ़ोल्डर', es: 'Nueva carpeta', fr: 'Nouveau dossier', pt: 'Nova pasta' },
  'move.to.folder': { en: 'Move to folder', hi: 'फ़ोल्डर में ले जाएं', es: 'Mover a carpeta', fr: 'Déplacer vers dossier', pt: 'Mover para pasta' },
  'no.folder': { en: 'No folder', hi: 'कोई फ़ोल्डर नहीं', es: 'Sin carpeta', fr: 'Aucun dossier', pt: 'Sem pasta' },
  'uncategorized': { en: 'Uncategorized', hi: 'अवर्गीकृत', es: 'Sin categoría', fr: 'Non classé', pt: 'Sem categoria' },
  'delete.folder': { en: 'Delete folder', hi: 'फ़ोल्डर हटाएं', es: 'Eliminar carpeta', fr: 'Supprimer dossier', pt: 'Excluir pasta' },
  'folder.name': { en: 'Folder name', hi: 'फ़ोल्डर का नाम', es: 'Nombre de carpeta', fr: 'Nom du dossier', pt: 'Nome da pasta' },
  'generating.title': { en: 'Generating title...', hi: 'शीर्षक बन रहा है...', es: 'Generando título...', fr: 'Génération du titre...', pt: 'Gerando título...' },
  'speak': { en: 'Read aloud', hi: 'ज़ोर से पढ़ें', es: 'Leer en voz alta', fr: 'Lire à haute voix', pt: 'Ler em voz alta' },
  'speak.stop': { en: 'Stop', hi: 'रोकें', es: 'Detener', fr: 'Arrêter', pt: 'Parar' },
  'pin.chat': { en: 'Pin chat', hi: 'चैट पिन करें', es: 'Fijar chat', fr: 'Épingler le chat', pt: 'Fixar chat' },
  'unpin.chat': { en: 'Unpin chat', hi: 'पिन हटाएं', es: 'Desfijar chat', fr: 'Détacher le chat', pt: 'Desafixar chat' },
  'pinned': { en: 'Pinned', hi: 'पिन किए गए', es: 'Fijados', fr: 'Épinglés', pt: 'Fixados' },
  'accent.color': { en: 'Accent color', hi: 'रंग थीम', es: 'Color de acento', fr: 'Couleur d\'accent', pt: 'Cor de destaque' },

  'code': { en: 'code', hi: 'कोड', es: 'código', fr: 'code', pt: 'código' },

  'new.chat.title': { en: 'New Chat', hi: 'नई चैट', es: 'Nuevo Chat', fr: 'Nouveau Chat', pt: 'Novo Chat' },

  'suggestion.1': { en: 'Explain quantum computing in simple terms', hi: 'क्वांटम कंप्यूटिंग को सरल शब्दों में समझाएं', es: 'Explica la computación cuántica en términos simples', fr: 'Expliquer l\'informatique quantique en termes simples', pt: 'Explique a computação quântica em termos simples' },
  'suggestion.2': { en: 'Write a Python script to sort a list', hi: 'सूची को सॉर्ट करने के लिए Python स्क्रिप्ट लिखें', es: 'Escribe un script de Python para ordenar una lista', fr: 'Écrire un script Python pour trier une liste', pt: 'Escreva um script Python para ordenar uma lista' },
  'suggestion.3': { en: 'Give me recipe ideas for dinner', hi: 'रात के खाने के लिए रेसिपी के विचार दें', es: 'Dame ideas de recetas para la cena', fr: 'Donnez-moi des idées de recettes pour le dîner', pt: 'Dê-me ideias de receitas para o jantar' },
  'suggestion.4': { en: 'What are best practices for web security?', hi: 'वेब सुरक्षा के लिए सर्वोत्तम अभ्यास क्या हैं?', es: '¿Cuáles son las mejores prácticas de seguridad web?', fr: 'Quelles sont les meilleures pratiques de sécurité web ?', pt: 'Quais são as melhores práticas de segurança web?' },

  'suggestion.short.1': { en: 'Explain quantum computing', hi: 'क्वांटम कंप्यूटिंग', es: 'Computación cuántica', fr: 'Informatique quantique', pt: 'Computação quântica' },
  'suggestion.short.2': { en: 'Write Python code', hi: 'Python कोड लिखें', es: 'Escribir código Python', fr: 'Écrire du code Python', pt: 'Escrever código Python' },
  'suggestion.short.3': { en: 'Recipe ideas', hi: 'रेसिपी विचार', es: 'Ideas de recetas', fr: 'Idées de recettes', pt: 'Ideias de receitas' },
  'suggestion.short.4': { en: 'Web security tips', hi: 'वेब सुरक्षा टिप्स', es: 'Consejos de seguridad web', fr: 'Conseils de sécurité web', pt: 'Dicas de segurança web' }
};
