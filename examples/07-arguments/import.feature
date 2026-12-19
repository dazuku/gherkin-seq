Feature: User import

  Scenario: Import users from a file
    Given the following users exist
      | name | role  |
      | Ada  | admin |
      | Bo   | guest |
    When the admin uploads the import file
      """json
      {
        "users": ["Cy; Di"],
        "notify": true
      }
      """
    Then the import report is shown
