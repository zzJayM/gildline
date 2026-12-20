import { AgentForm } from "@/components/AgentForm";
import { agentChoices, aiConfigured } from "@/lib/agents";

export default async function AgentsPage() {
  const choices = await agentChoices();
  return (
    <>
      <header className="page-head">
        <div>
          <h1>Agents</h1>
          <p>
            Ask about a repository, a build, a change review, or recent logs and alerts in this workshop. The agent reads
            workshop notes and does not change code, deploy, or send messages.
          </p>
        </div>
      </header>
      <AgentForm available={aiConfigured()} {...choices} />
    </>
  );
}
