Feature: Money transfer

  Scenario Outline: Transfer between own accounts
    Given the customer has <balance> EUR in checking
    When the customer transfers <amount> EUR to savings
    Then the transfer is <outcome>

    Examples:
      | balance | amount | outcome  |
      | 100     | 30     | accepted |
      | 100     | 250    | rejected |
