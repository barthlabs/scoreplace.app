# Runbook: refresh direcionado das recovery operacionais

O modo `scripts/deploy-operation-legacy-gate-v2.sh --refresh-recovery-only` alinha apenas as duas recovery V2 indicadas pelo manifesto regional. Não atualiza as seis callables normais, não muda IAM e não publica Hosting.

## Transação

Antes de implantar, o wrapper prepara a credencial persistente de conta de serviço e autentica o `gcloud` com essa mesma chave. O publicador valida o gate privado e as seis callables normais, captura imagem, revisão servida, variáveis, configuração do serviço e IAM das duas recovery. Exige dez minutos sem requests e confirma a janela novamente; se Monitoring não fornecer pontos métricos, espera cinco minutos adicionais e exige novas leituras bem-sucedidas de logs antes de permitir qualquer mudança de tráfego. Faz deploy apenas das imagens por digest aprovadas no manifesto. O SDK `google-auth-library` deve estar resolvível pelos módulos de `functions/` ou da raiz para consultar Monitoring.

O `latestReady` e a revisão servida precisam corresponder à imagem aprovada. Se uma implantação, verificação de configuração ou `--check-live` falhar, o rollback roteia somente os serviços alterados nesta tentativa para as revisões nomeadas capturadas, na ordem inversa. Uma falha no gate de inatividade, antes de alterar um serviço, não muda o tráfego. Revisões Cloud Run são imutáveis: o rollback restaura o tráfego, mas mantém a revisão nova como `latestReady`. O estado privado registra o resultado; uma retomada valida a revisão nova antes de continuar. Não apague o estado nem force tráfego manualmente enquanto houver erro de rollback.

Um lock exclusivo em `.claude/tmp/operation-recovery-v2-refresh.lock` impede duas transações simultâneas. Se restar um lock após interrupção, confirme que não há publicador ativo antes de removê-lo.

## Conclusão

Após o comando direcionado terminar com gate validado, execute `scripts/deploy-operation-legacy-gate-v2.sh --check-live`. Só então retome a etapa pendente de backup com `scripts/deploy-hosting.sh --resume-backups`. Se qualquer verificação falhar, preserve o estado privado e investigue antes de retomar.
