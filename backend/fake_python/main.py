from agent_pipeline import run_multi_agent_fact_check


def check_fake_news(claim: str):
    return run_multi_agent_fact_check(claim)


if __name__ == "__main__":
    result = check_fake_news(input("Enter news claim: "))
    print(result["verdict"], result["explanation"])
